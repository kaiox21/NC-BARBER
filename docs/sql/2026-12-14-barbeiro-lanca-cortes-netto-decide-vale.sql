-- 14/12/2026: barbeiro volta a lançar os próprios cortes; o vale (adiantamento) é o que precisa de autorização,
-- e quem autoriza agora é o dono (Netto), que também lança vale já aprovado. A gerente (Clara) saiu.
-- Idempotente.
--
--   • barbeiro (nem admin nem gerente): cria/edita/apaga agendamentos com barbeiro_id = ele mesmo.
--   • admin (dono): continua só lendo os cortes; passa a gerenciar adiantamentos (lançar, aprovar, recusar, excluir).
--   • gerente: continua igual (hoje só a conta de teste do Kaio).

-- 1. Cortes do próprio barbeiro ──────────────────────────────────────────────
drop policy if exists "barbeiro gerencia os proprios agendamentos" on public.agendamentos;
create policy "barbeiro gerencia os proprios agendamentos"
  on public.agendamentos for all to authenticated
  using (barbeiro_id = auth.uid() and not public.is_admin())
  with check (barbeiro_id = auth.uid() and not public.is_admin());

drop policy if exists "barbeiro gerencia os servicos dos proprios agendamentos" on public.agendamento_servicos;
create policy "barbeiro gerencia os servicos dos proprios agendamentos"
  on public.agendamento_servicos for all to authenticated
  using (not public.is_admin() and exists (
    select 1 from public.agendamentos a where a.id = agendamento_id and a.barbeiro_id = auth.uid()))
  with check (not public.is_admin() and exists (
    select 1 from public.agendamentos a where a.id = agendamento_id and a.barbeiro_id = auth.uid()));

-- 2. Dono gerencia vales ─────────────────────────────────────────────────────
drop policy if exists "admin gerencia adiantamentos" on public.adiantamentos;
create policy "admin gerencia adiantamentos"
  on public.adiantamentos for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 3. Pessoas (feito via MCP em 14/12, registrado aqui) ─────────────────────────
-- Clara (gerente) excluída: delete from auth.users where email = 'clarinhaaa9900@gmail.com';  (cascata em barbeiros)
-- Carlos virou "Barbeiro" com e-mail barbeiro@gmail.com (auth.users, auth.identities e barbeiros).
-- Junin: ativo = false + banned_until = 'infinity' (não dá para apagar: agendamentos não tem cascade).
