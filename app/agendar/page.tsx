'use client';
// Página pública de agendamento (/agendar). Sem login: o cliente escolhe o barbeiro, monta o combo,
// vê os horários livres e marca. Não lê nem grava tabelas — só chama as funções de
// docs/sql/2026-12-17-agendamento-publico.sql, que fazem a trava contra horário duplicado.
import { useState, useEffect } from 'react';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  'https://lhgtadmhbembpovvwglz.supabase.co',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxoZ3RhZG1oYmVtYnBvdnZ3Z2x6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI2OTczMTksImV4cCI6MjA4ODI3MzMxOX0.JG23D3-z7JxrVKK6q3tjInHzSzudt-TuwhFLwWb1TVk',
  { auth: { persistSession: false } }
);

// Expediente igual ao do banco: início de 15 em 15 min, 08:00–12:00 e 13:00–20:30
const TURNOS   = [[8 * 60, 12 * 60], [13 * 60, 20 * 60 + 30]];
const PASSO    = 15;
const DIAS     = 30;
const WEEKDAYS = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const MONTHS   = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];

const toMin    = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const toHora   = (m: number) => `${String(Math.floor(m / 60)).padStart(2,'0')}:${String(m % 60).padStart(2,'0')}`;
const toDate   = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const fmtBRL   = (v: number) => `R$ ${v.toFixed(2).replace('.', ',')}`;
const fmtDur   = (m: number) => m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2,'0') : ''}`;
const fmtFone  = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2)  return d;
  if (d.length <= 7)  return `(${d.slice(0,2)}) ${d.slice(2)}`;
  return `(${d.slice(0,2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
};

const ERROS = {
  HORARIO_OCUPADO:    'Esse horário acabou de ser ocupado. Escolha outro.',
  HORARIO_PASSOU:     'Esse horário já passou. Escolha outro.',
  FORA_DO_EXPEDIENTE: 'Esse combo não cabe nesse horário. Escolha outro.',
  LIMITE_TELEFONE:    'Esse telefone já tem agendamento nesse dia (ou 3 marcados). Fale com a barbearia.',
  NOME_INVALIDO:      'Informe seu nome.',
  FONE_INVALIDO:      'Informe um telefone com DDD.',
};

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Bebas+Neue&display=swap');
  *, *::before, *::after { box-sizing:border-box; margin:0; padding:0; }
  body { background:#09090b; }
  :root { --gold:#f59e0b; --gold2:#eab308; --bg:#09090b; --surface:#18181b; --surface2:#27272a; --border:#27272a; --border2:#3f3f46;
          --text:#fafafa; --muted:#a1a1aa; --dim:#52525b; --red:#f87171; --green:#4ade80; --font:'DM Sans',sans-serif; }
  .ag { min-height:100dvh; background:radial-gradient(ellipse at 50% 0%,#2a1a00 0%,#09090b 55%); font-family:var(--font); color:var(--text); }
  .ag-wrap { max-width:480px; margin:0 auto; padding:2rem 1.2rem 8rem; }
  .ag-logo { font-family:'Bebas Neue'; font-size:3.2rem; color:var(--gold); letter-spacing:0.06em; line-height:1; text-align:center; }
  .ag-sub  { color:var(--dim); font-size:0.72rem; letter-spacing:0.25em; text-transform:uppercase; text-align:center; margin:0.2rem 0 2rem; }
  .blk { background:var(--surface); border:1px solid var(--border); border-radius:14px; padding:1.1rem; margin-bottom:1rem; }
  .blk-t { font-size:0.7rem; font-weight:600; letter-spacing:0.1em; text-transform:uppercase; color:var(--dim); margin-bottom:0.8rem; display:flex; justify-content:space-between; }
  .blk-t b { color:var(--gold); font-weight:700; letter-spacing:0; text-transform:none; font-size:0.8rem; }
  .row { display:flex; gap:0.5rem; overflow-x:auto; scrollbar-width:none; padding-bottom:0.2rem; }
  .row::-webkit-scrollbar { display:none; }
  .chip { flex-shrink:0; padding:0.6rem 0.9rem; border-radius:12px; border:1.5px solid var(--border2); background:var(--surface2); color:var(--text);
          font-family:var(--font); font-size:0.9rem; font-weight:600; cursor:pointer; display:flex; flex-direction:column; align-items:center; gap:0.1rem; }
  .chip.on { background:var(--gold); border-color:var(--gold); color:#000; }
  .chip small { font-size:0.65rem; font-weight:600; text-transform:uppercase; color:var(--muted); }
  .chip.on small { color:#000; }
  .barb { display:flex; align-items:center; gap:0.5rem; flex-direction:row; }
  .av { width:28px; height:28px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-weight:700; font-size:0.8rem; color:#000; }
  .svc { display:flex; align-items:center; gap:0.8rem; width:100%; padding:0.8rem 0.9rem; margin-bottom:0.5rem; border-radius:12px; border:1.5px solid var(--border2);
         background:var(--surface2); color:var(--text); font-family:var(--font); cursor:pointer; text-align:left; }
  .svc.on { border-color:var(--gold); background:rgba(245,158,11,0.08); }
  .svc-i { font-size:1.3rem; }
  .svc-n { flex:1; font-weight:600; font-size:0.92rem; }
  .svc-d { font-size:0.75rem; color:var(--muted); }
  .svc-p { font-weight:700; color:var(--gold); font-size:0.9rem; }
  .svc-c { width:22px; height:22px; border-radius:6px; border:1.5px solid var(--border2); display:flex; align-items:center; justify-content:center; font-size:0.8rem; color:#000; }
  .svc.on .svc-c { background:var(--gold); border-color:var(--gold); }
  .grid { display:grid; grid-template-columns:repeat(4,1fr); gap:0.45rem; }
  .slot { padding:0.6rem 0; border-radius:10px; border:1.5px solid var(--border2); background:var(--surface2); color:var(--text); font-family:var(--font); font-weight:600; font-size:0.88rem; cursor:pointer; }
  .slot.on { background:var(--gold); border-color:var(--gold); color:#000; }
  .hint { color:var(--dim); font-size:0.85rem; text-align:center; padding:0.8rem 0; }
  .inp { width:100%; padding:0.75rem 1rem; margin-bottom:0.6rem; background:var(--surface2); border:1.5px solid var(--border2); border-radius:10px; color:var(--text); font-size:1rem; font-family:var(--font); outline:none; }
  .inp:focus { border-color:var(--gold); }
  .bar { position:fixed; left:0; right:0; bottom:0; background:rgba(9,9,11,0.94); backdrop-filter:blur(12px); border-top:1px solid var(--border); padding:0.9rem 1.2rem calc(0.9rem + env(safe-area-inset-bottom)); }
  .bar-in { max-width:480px; margin:0 auto; }
  .bar-sum { display:flex; justify-content:space-between; font-size:0.85rem; color:var(--muted); margin-bottom:0.6rem; }
  .bar-sum b { color:var(--text); }
  .btn { width:100%; padding:0.9rem; background:linear-gradient(90deg,var(--gold),var(--gold2)); border:none; border-radius:10px; color:#000; font-weight:700; font-size:1rem; font-family:var(--font); cursor:pointer; }
  .btn:disabled { opacity:0.35; cursor:not-allowed; }
  .err { color:var(--red); font-size:0.85rem; margin-bottom:0.6rem; background:rgba(248,113,113,0.08); padding:0.55rem 0.75rem; border-radius:8px; border:1px solid rgba(248,113,113,0.2); }
  .ok { text-align:center; padding:2.5rem 1.2rem; }
  .ok-i { font-size:3rem; margin-bottom:0.6rem; }
  .ok-t { font-size:1.3rem; font-weight:700; margin-bottom:1.2rem; }
  .ok-l { display:flex; justify-content:space-between; padding:0.55rem 0; border-bottom:1px solid var(--border); font-size:0.92rem; }
  .ok-l span { color:var(--muted); }
`;

export default function AgendarPage() {
  const [barbeiros, setBarbeiros] = useState([]);
  const [servicos, setServicos]   = useState([]);
  const [loading, setLoading]     = useState(true);
  const [barberId, setBarberId]   = useState(null);
  const [selSvcs, setSelSvcs]     = useState([]);
  const [dia, setDia]             = useState(null);
  const [ocupados, setOcupados]   = useState(null);
  const [hora, setHora]           = useState(null);
  const [nome, setNome]           = useState('');
  const [fone, setFone]           = useState('');
  const [saving, setSaving]       = useState(false);
  const [erro, setErro]           = useState('');
  const [feito, setFeito]         = useState(null);

  useEffect(() => {
    Promise.all([supabase.rpc('agenda_publica_barbeiros'), supabase.rpc('agenda_publica_servicos')])
      .then(([b, s]) => {
        setBarbeiros(b.data ?? []); setServicos(s.data ?? []); setLoading(false);
        if ((b.data ?? []).length === 1) setBarberId(b.data[0].id);
      });
  }, []);

  // Horários ocupados do barbeiro no dia escolhido
  const carregaOcupados = () => {
    if (!barberId || !dia) return;
    setOcupados(null);
    supabase.rpc('horarios_ocupados', { p_barbeiro: barberId, p_data: dia })
      .then(({ data }) => setOcupados((data ?? []).map(o => [toMin(o.inicio), toMin(o.fim)])));
  };
  useEffect(carregaOcupados, [barberId, dia]);

  const combo   = servicos.filter(s => selSvcs.includes(s.id));
  const duracao = combo.reduce((t, s) => t + Number(s.duracao), 0);
  const total   = combo.reduce((t, s) => t + Number(s.preco), 0);

  // Próximos 30 dias
  const hoje  = new Date();
  const dias  = Array.from({ length: DIAS + 1 }, (_, i) => new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + i));

  // Inícios livres: o combo inteiro cabe no turno e não encosta em nenhum agendamento
  const agoraMin = dia === toDate(hoje) ? hoje.getHours() * 60 + hoje.getMinutes() : -1;
  const livres = !ocupados || !duracao ? [] : TURNOS.flatMap(([ini, fim]) => {
    const out = [];
    for (let t = ini; t + duracao <= fim; t += PASSO)
      if (t > agoraMin && !ocupados.some(([a, b]) => a < t + duracao && b > t)) out.push(t);
    return out;
  });
  useEffect(() => { if (hora !== null && !livres.includes(hora)) setHora(null); }, [livres.join(), hora]);

  const toggleSvc = (id) => setSelSvcs(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);
  const pronto    = barberId && combo.length && dia && hora !== null && nome.trim().length >= 2 && fone.replace(/\D/g, '').length >= 10;

  const confirmar = async () => {
    if (!pronto || saving) return;
    setSaving(true); setErro('');
    const { error } = await supabase.rpc('agendar_publico', {
      p_barbeiro: barberId, p_data: dia, p_horario: toHora(hora), p_servicos: selSvcs, p_nome: nome.trim(), p_fone: fone,
    });
    setSaving(false);
    if (error) {
      const cod = Object.keys(ERROS).find(k => error.message?.includes(k));
      setErro(cod ? ERROS[cod] : 'Não foi possível marcar agora. Tente de novo.');
      console.error(error);
      if (cod === 'HORARIO_OCUPADO' || cod === 'HORARIO_PASSOU') { setHora(null); carregaOcupados(); }
      return;
    }
    setFeito({ barbeiro: barbeiros.find(b => b.id === barberId)?.nome, dia, hora: toHora(hora), combo, duracao, total });
  };

  if (feito) {
    const [y, m, d] = feito.dia.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return (
      <div className="ag"><style>{CSS}</style>
        <div className="ag-wrap"><div className="ag-logo">NC BARBER</div>
          <div className="blk ok">
            <div className="ok-i">✅</div>
            <div className="ok-t">Horário marcado!</div>
            <div className="ok-l"><span>Barbeiro</span><b>{feito.barbeiro}</b></div>
            <div className="ok-l"><span>Dia</span><b>{WEEKDAYS[dt.getDay()]}, {d} de {MONTHS[m - 1]}</b></div>
            <div className="ok-l"><span>Horário</span><b>{feito.hora}</b></div>
            <div className="ok-l"><span>Serviços</span><b>{feito.combo.map(s => s.nome).join(' + ')}</b></div>
            <div className="ok-l"><span>Tempo</span><b>{fmtDur(feito.duracao)}</b></div>
            <div className="ok-l"><span>Valor</span><b>{fmtBRL(feito.total)}</b></div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ag"><style>{CSS}</style>
      <div className="ag-wrap">
        <div className="ag-logo">NC BARBER</div>
        <div className="ag-sub">Agende seu horário</div>

        {loading ? <div className="hint">Carregando…</div> : <>
          <div className="blk">
            <div className="blk-t">1. Barbeiro</div>
            <div className="row">
              {barbeiros.map(b => (
                <button key={b.id} className={`chip barb ${barberId === b.id ? 'on' : ''}`} onClick={() => setBarberId(b.id)}>
                  <span className="av" style={{ background: b.cor || '#f59e0b' }}>{b.avatar || b.nome?.[0]}</span>{b.nome}
                </button>
              ))}
            </div>
          </div>

          <div className="blk">
            <div className="blk-t">2. Monte seu combo {combo.length > 0 && <b>{fmtDur(duracao)} · {fmtBRL(total)}</b>}</div>
            {servicos.map(s => (
              <button key={s.id} className={`svc ${selSvcs.includes(s.id) ? 'on' : ''}`} onClick={() => toggleSvc(s.id)}>
                <span className="svc-i">{s.icone}</span>
                <span className="svc-n">{s.nome}<div className="svc-d">{s.duracao} min</div></span>
                <span className="svc-p">{fmtBRL(Number(s.preco))}</span>
                <span className="svc-c">{selSvcs.includes(s.id) ? '✓' : ''}</span>
              </button>
            ))}
          </div>

          <div className="blk">
            <div className="blk-t">3. Dia</div>
            <div className="row">
              {dias.map((d, i) => (
                <button key={i} className={`chip ${dia === toDate(d) ? 'on' : ''}`} onClick={() => setDia(toDate(d))}>
                  <small>{i === 0 ? 'Hoje' : WEEKDAYS[d.getDay()]}</small>{d.getDate()}<small>{MONTHS[d.getMonth()]}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="blk">
            <div className="blk-t">4. Horário</div>
            {!barberId ? <div className="hint">Escolha o barbeiro.</div>
              : !combo.length ? <div className="hint">Escolha pelo menos um serviço.</div>
              : !dia ? <div className="hint">Escolha o dia.</div>
              : !ocupados ? <div className="hint">Carregando horários…</div>
              : !livres.length ? <div className="hint">Sem horário livre nesse dia para esse combo.</div>
              : <div className="grid">
                  {livres.map(t => <button key={t} className={`slot ${hora === t ? 'on' : ''}`} onClick={() => setHora(t)}>{toHora(t)}</button>)}
                </div>}
          </div>

          <div className="blk">
            <div className="blk-t">5. Seus dados</div>
            <input className="inp" placeholder="Seu nome" value={nome} maxLength={60} onChange={e => setNome(e.target.value)} autoComplete="name" />
            <input className="inp" placeholder="WhatsApp com DDD" value={fone} inputMode="tel" onChange={e => setFone(fmtFone(e.target.value))} autoComplete="tel" />
          </div>
        </>}
      </div>

      <div className="bar"><div className="bar-in">
        {erro && <div className="err">{erro}</div>}
        {combo.length > 0 && <div className="bar-sum"><span>{combo.length} serviço{combo.length > 1 ? 's' : ''} · <b>{fmtDur(duracao)}</b></span><b>{fmtBRL(total)}</b></div>}
        <button className="btn" disabled={!pronto || saving} onClick={confirmar}>
          {saving ? 'Marcando…' : hora !== null && dia ? `Confirmar ${toHora(hora)}` : 'Confirmar horário'}
        </button>
      </div></div>
    </div>
  );
}
