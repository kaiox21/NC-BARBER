-- Agendamento público (17/12/2026)
-- Página /agendar: o cliente, sem login, escolhe barbeiro, monta o combo de serviços,
-- vê os horários livres e marca. Tempo e valor = soma dos serviços escolhidos.
--
-- A página NÃO lê nem grava as tabelas direto (o anon continua sem acesso a agendamentos).
-- Tudo passa por estas funções SECURITY DEFINER, que devolvem só o necessário:
--   agenda_publica_barbeiros()  → barbeiros que atendem (sem email)
--   agenda_publica_servicos()   → serviços ativos (nome, preço, duração)
--   horarios_ocupados(b, d)     → intervalos ocupados do dia, sem nome/telefone de cliente
--   agendar_publico(...)        → grava, com trava por barbeiro+dia para dois clientes
--                                 não pegarem o mesmo horário ao mesmo tempo
--
-- Expediente: 08:00–12:00 e 13:00–20:30 (grade antiga ia até o início às 20:00), todos os dias,
-- até 30 dias à frente, início em múltiplos de 15 min.

create or replace function public.agenda_publica_barbeiros()
returns table (id uuid, nome text, avatar text, cor text)
language sql stable security definer set search_path = public as $$
  select b.id, b.nome, b.avatar, b.cor
  from barbeiros b
  where b.ativo and b.agenda_publica and not coalesce(b.gerente, false)
  order by b.admin desc, b.nome;
$$;

create or replace function public.agenda_publica_servicos()
returns table (id bigint, nome text, icone text, preco numeric, duracao int)
language sql stable security definer set search_path = public as $$
  select s.id::bigint, s.nome, s.icone, s.preco::numeric, s.duracao::int
  from servicos s where s.ativo order by s.id;
$$;

create or replace function public.horarios_ocupados(p_barbeiro uuid, p_data date)
returns table (inicio time, fim time)
language sql stable security definer set search_path = public as $$
  select a.horario::time,
         (a.horario::time + make_interval(mins => coalesce(nullif(a.duracao_total, 0), 30)))::time
  from agendamentos a
  where a.barbeiro_id = p_barbeiro and a.data = p_data and a.status <> 'cancelado'
  order by 1;
$$;

create or replace function public.agendar_publico(
  p_barbeiro uuid, p_data date, p_horario time, p_servicos bigint[], p_nome text, p_fone text
) returns int
language plpgsql security definer set search_path = public as $$
declare
  agora   timestamp := now() at time zone 'America/Sao_Paulo';
  v_fone  text := regexp_replace(coalesce(p_fone, ''), '\D', '', 'g');
  v_nome  text := btrim(coalesce(p_nome, ''));
  v_dur   int;
  v_total numeric;
  v_qtd   int;
  v_fim   time;
  v_id    int;
begin
  -- dados do cliente
  if length(v_nome) < 2 or length(v_nome) > 60 then raise exception 'NOME_INVALIDO'; end if;
  if length(v_fone) not between 10 and 13 then raise exception 'FONE_INVALIDO'; end if;

  -- barbeiro
  if not exists (select 1 from barbeiros where id = p_barbeiro and ativo and agenda_publica and not coalesce(gerente, false)) then
    raise exception 'BARBEIRO_INVALIDO';
  end if;

  -- serviços: soma de tempo e valor do combo
  select count(*), sum(duracao), sum(preco) into v_qtd, v_dur, v_total
  from servicos where id = any(p_servicos) and ativo;
  if v_qtd = 0 or v_qtd <> cardinality(array(select distinct unnest(p_servicos))) then
    raise exception 'SERVICOS_INVALIDOS';
  end if;

  -- data e horário
  if p_data < agora::date or p_data > agora::date + 30 then raise exception 'DATA_INVALIDA'; end if;
  if p_data = agora::date and p_horario <= agora::time then raise exception 'HORARIO_PASSOU'; end if;
  if extract(minute from p_horario)::int % 15 <> 0 or extract(second from p_horario) <> 0 then
    raise exception 'HORARIO_INVALIDO';
  end if;
  if p_horario + make_interval(mins => v_dur) < p_horario then raise exception 'FORA_DO_EXPEDIENTE'; end if; -- passou da meia-noite
  v_fim := p_horario + make_interval(mins => v_dur);
  if not ((p_horario >= '08:00' and v_fim <= '12:00') or (p_horario >= '13:00' and v_fim <= '20:30')) then
    raise exception 'FORA_DO_EXPEDIENTE';
  end if;

  -- trava: um agendamento por vez na agenda deste barbeiro neste dia
  perform pg_advisory_xact_lock(hashtextextended(p_barbeiro::text || p_data::text, 0));

  if exists (
    select 1 from agendamentos a
    where a.barbeiro_id = p_barbeiro and a.data = p_data and a.status <> 'cancelado'
      and a.horario::time < v_fim
      and (a.horario::time + make_interval(mins => coalesce(nullif(a.duracao_total, 0), 30)))::time > p_horario
  ) then
    raise exception 'HORARIO_OCUPADO';
  end if;

  -- contra trote: no máximo 1 por telefone no dia e 3 futuros
  if (select count(*) from agendamentos
      where regexp_replace(coalesce(cliente_fone, ''), '\D', '', 'g') = v_fone
        and status = 'confirmado' and data = p_data) >= 1
  or (select count(*) from agendamentos
      where regexp_replace(coalesce(cliente_fone, ''), '\D', '', 'g') = v_fone
        and status = 'confirmado' and data >= agora::date) >= 3 then
    raise exception 'LIMITE_TELEFONE';
  end if;

  insert into agendamentos (barbeiro_id, cliente_nome, cliente_fone, data, horario, total, duracao_total, desconto, status)
  values (p_barbeiro, v_nome, p_fone, p_data, p_horario, v_total, v_dur, 0, 'confirmado')
  returning id into v_id;

  insert into agendamento_servicos (agendamento_id, servico_id, preco_cobrado)
  select v_id, s.id, s.preco from servicos s where s.id = any(p_servicos);

  return v_id;
end;
$$;

revoke all on function public.agenda_publica_barbeiros()                                   from public;
revoke all on function public.agenda_publica_servicos()                                    from public;
revoke all on function public.horarios_ocupados(uuid, date)                                from public;
revoke all on function public.agendar_publico(uuid, date, time, bigint[], text, text)      from public;
grant execute on function public.agenda_publica_barbeiros()                                to anon, authenticated;
grant execute on function public.agenda_publica_servicos()                                 to anon, authenticated;
grant execute on function public.horarios_ocupados(uuid, date)                             to anon, authenticated;
grant execute on function public.agendar_publico(uuid, date, time, bigint[], text, text)   to anon, authenticated;

-- 18/12/2026: quem aparece na página. Barbeiro com agenda_publica = false some da lista
-- e agendar_publico recusa (BARBEIRO_INVALIDO). Continua normal no app.
-- (as duas funções acima já estão com esse filtro; rode o alter table antes delas num banco novo)
alter table public.barbeiros add column if not exists agenda_publica boolean not null default true;
update public.barbeiros set agenda_publica = false where email = 'barbeiro@gmail.com';
