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


// Cortes (escolhe um) x adicionais (soma quantos quiser) — separados pelo nome do serviço
const isCorte = (s) => /corte|degrad/i.test(s.nome);

const PASSOS = ['Barbeiro', 'Serviços', 'Dia e hora', 'Seus dados'];

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700&family=Bebas+Neue&display=swap');
  *, *::before, *::after { box-sizing:border-box; margin:0; padding:0; }
  body { background:#09090b; }
  :root { --gold:#f59e0b; --gold2:#eab308; --bg:#09090b; --surface:#18181b; --surface2:#27272a; --border:#27272a; --border2:#3f3f46;
          --text:#fafafa; --muted:#a1a1aa; --dim:#71717a; --red:#f87171; --green:#4ade80; --paper:#fdf6e3; --ink:#1c1917; --font:'DM Sans',sans-serif; }
  .ag { min-height:100dvh; background:radial-gradient(ellipse at 50% -10%,#2a1a00 0%,#09090b 50%); font-family:var(--font); color:var(--text); }
  .ag-wrap { max-width:480px; margin:0 auto; padding:1.4rem 1.2rem 15rem; }
  button { font-family:var(--font); }
  button:focus-visible, input:focus-visible { outline:2px solid var(--gold); outline-offset:2px; }

  .ag-top { display:flex; align-items:center; justify-content:space-between; min-height:2.4rem; }
  .ag-logo { font-family:'Bebas Neue'; font-size:2rem; color:var(--gold); letter-spacing:0.06em; line-height:1; }
  .ag-voltar { background:none; border:none; color:var(--muted); font-size:0.95rem; font-weight:500; cursor:pointer; padding:0.4rem 0; }
  .ag-voltar:hover { color:var(--text); }

  /* progresso: o passo atual leva o nome; os outros são só um traço */
  .prog { display:flex; gap:0.35rem; margin:1.2rem 0 1.8rem; }
  .prog-i { flex:1; }
  .prog-bar { height:4px; border-radius:4px; background:var(--surface2); transition:background 0.3s; }
  .prog-i.feito .prog-bar, .prog-i.agora .prog-bar { background:var(--gold); }
  .prog-n { font-size:0.75rem; color:var(--dim); margin-top:0.45rem; }
  .prog-i.agora .prog-n { color:var(--gold); font-weight:600; }

  .q { font-family:'Bebas Neue'; font-size:2.6rem; line-height:0.95; letter-spacing:0.02em; margin-bottom:0.6rem; }
  .q-ajuda { color:var(--muted); font-size:0.95rem; line-height:1.5; margin-bottom:1.5rem; max-width:34ch; }
  .grupo { font-size:0.95rem; font-weight:600; margin:1.6rem 0 0.25rem; }
  .grupo-ajuda { color:var(--dim); font-size:0.85rem; margin-bottom:0.7rem; }
  .vazio { color:var(--muted); font-size:0.95rem; line-height:1.5; padding:1.2rem; border:1.5px dashed var(--border2); border-radius:14px; text-align:center; }

  /* barbeiros */
  .barbs { display:grid; grid-template-columns:1fr 1fr; gap:0.7rem; }
  .barb { display:flex; flex-direction:column; align-items:center; gap:0.7rem; padding:1.3rem 0.8rem; border-radius:16px; border:1.5px solid var(--border2);
          background:var(--surface); color:var(--text); cursor:pointer; transition:border-color 0.15s, transform 0.15s; }
  .barb:hover { border-color:var(--gold); }
  .barb:active { transform:scale(0.97); }
  .barb.on { border-color:var(--gold); background:rgba(245,158,11,0.1); }
  .barb-av { width:58px; height:58px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-family:'Bebas Neue'; font-size:1.8rem; color:#000; }
  .barb-n { font-weight:600; font-size:1rem; }

  /* serviços */
  .svc { display:flex; align-items:center; gap:0.85rem; width:100%; padding:0.9rem 1rem; margin-bottom:0.5rem; border-radius:14px; border:1.5px solid var(--border2);
         background:var(--surface); color:var(--text); cursor:pointer; text-align:left; transition:border-color 0.15s; }
  .svc:hover { border-color:var(--dim); }
  .svc.on { border-color:var(--gold); background:rgba(245,158,11,0.08); }
  .svc-i { font-size:1.35rem; width:1.6rem; text-align:center; }
  .svc-txt { flex:1; }
  .svc-n { font-weight:600; font-size:0.98rem; }
  .svc-d { font-size:0.82rem; color:var(--dim); margin-top:0.1rem; }
  .svc-p { font-weight:700; color:var(--gold); font-size:0.95rem; white-space:nowrap; }
  .marca { width:24px; height:24px; flex-shrink:0; border:1.5px solid var(--border2); display:flex; align-items:center; justify-content:center; font-size:0.85rem; color:#000; font-weight:700; }
  .marca.radio { border-radius:50%; }
  .marca.check { border-radius:7px; }
  .svc.on .marca { background:var(--gold); border-color:var(--gold); }

  /* dias e horários */
  .dias { display:flex; gap:0.5rem; overflow-x:auto; scrollbar-width:none; margin:0 -1.2rem; padding:0 1.2rem 0.3rem; scroll-snap-type:x mandatory; scroll-padding-inline:1.2rem; }
  .dias::-webkit-scrollbar { display:none; }
  .dia { flex-shrink:0; width:62px; padding:0.7rem 0; border-radius:14px; border:1.5px solid var(--border2); background:var(--surface); color:var(--text);
         cursor:pointer; display:flex; flex-direction:column; align-items:center; gap:0.15rem; scroll-snap-align:start; }
  .dia.on { background:var(--gold); border-color:var(--gold); color:#000; }
  .dia-s { font-size:0.75rem; color:var(--muted); }
  .dia-n { font-family:'Bebas Neue'; font-size:1.7rem; line-height:1; }
  .dia-m { font-size:0.72rem; color:var(--dim); }
  .dia.on .dia-s, .dia.on .dia-m { color:#000; }
  .turno { display:flex; align-items:baseline; justify-content:space-between; font-size:0.95rem; font-weight:600; margin:1.4rem 0 0.6rem; }
  .turno small { color:var(--dim); font-weight:400; font-size:0.82rem; }
  .horas { display:grid; grid-template-columns:repeat(4,1fr); gap:0.45rem; }
  .hora { padding:0.7rem 0; border-radius:10px; border:1.5px solid var(--border2); background:var(--surface); color:var(--text); font-weight:600; font-size:0.95rem; cursor:pointer; }
  .hora:hover { border-color:var(--gold); }
  .hora.on { background:var(--gold); border-color:var(--gold); color:#000; }

  /* dados */
  .lbl { display:block; font-size:0.9rem; font-weight:600; margin:0 0 0.4rem; }
  .lbl small { display:block; color:var(--dim); font-weight:400; font-size:0.82rem; margin-top:0.1rem; }
  .inp { width:100%; padding:0.85rem 1rem; margin-bottom:1.2rem; background:var(--surface); border:1.5px solid var(--border2); border-radius:12px; color:var(--text); font-size:1.05rem; font-family:var(--font); outline:none; }
  .inp:focus { border-color:var(--gold); }

  /* a comanda: resumo que vai se preenchendo, preso embaixo */
  .rodape { position:fixed; left:0; right:0; bottom:0; padding:0 1rem calc(0.9rem + env(safe-area-inset-bottom)); background:linear-gradient(transparent, #09090b 28%); }
  .rodape-in { max-width:480px; margin:0 auto; }
  .comanda { background:var(--paper); color:var(--ink); border-radius:12px 12px 4px 4px; padding:0.85rem 1rem 0.75rem; margin-bottom:0.6rem; position:relative;
             box-shadow:0 -6px 30px rgba(0,0,0,0.5); }
  .comanda::after { content:''; position:absolute; left:0; right:0; bottom:-6px; height:6px;
             background:radial-gradient(circle at 6px 0, transparent 5px, var(--paper) 5.5px) -6px 0 / 12px 6px repeat-x; }
  .com-l { display:flex; justify-content:space-between; gap:1rem; font-size:0.88rem; padding:0.18rem 0; }
  .com-l span { color:#78716c; }
  .com-l b { font-weight:600; text-align:right; }
  .com-l b.falta { color:#a8a29e; font-weight:400; }
  .com-tot { display:flex; justify-content:space-between; align-items:baseline; border-top:1.5px dashed #d6d3d1; margin-top:0.4rem; padding-top:0.45rem; }
  .com-tot span { font-size:0.88rem; color:#78716c; }
  .com-tot b { font-family:'Bebas Neue'; font-size:1.7rem; line-height:1; letter-spacing:0.02em; }
  .btn { width:100%; padding:1rem; background:linear-gradient(90deg,var(--gold),var(--gold2)); border:none; border-radius:12px; color:#000; font-weight:700; font-size:1.05rem; cursor:pointer;
         box-shadow:0 4px 20px rgba(245,158,11,0.3); }
  .btn:disabled { background:var(--surface2); color:var(--dim); box-shadow:none; cursor:not-allowed; }
  .err { color:var(--red); font-size:0.9rem; line-height:1.4; margin-bottom:0.6rem; background:#1f1315; padding:0.65rem 0.85rem; border-radius:10px; border:1px solid rgba(248,113,113,0.3); }

  /* confirmado */
  .ok { text-align:center; padding-top:2rem; }
  .ok-selo { width:76px; height:76px; margin:0 auto 1.2rem; border-radius:50%; background:var(--gold); color:#000; display:flex; align-items:center; justify-content:center; font-size:2.2rem; font-weight:700;
             animation:selo 0.45s cubic-bezier(.2,1.6,.4,1); }
  @keyframes selo { from { transform:scale(0.3); opacity:0; } }
  .ok .comanda { text-align:left; margin:1.6rem 0 1.4rem; box-shadow:none; }
  .ok-dica { color:var(--muted); font-size:0.92rem; line-height:1.55; max-width:32ch; margin:0 auto; }
  @media (prefers-reduced-motion: reduce) { * { animation:none !important; transition:none !important; } }
`;

function Comanda({ barbeiro, combo, quando, duracao, total }) {
  return (
    <div className="comanda">
      <div className="com-l"><span>Barbeiro</span>{barbeiro ? <b>{barbeiro}</b> : <b className="falta">a escolher</b>}</div>
      <div className="com-l"><span>Serviços</span>{combo.length ? <b>{combo.map(s => s.nome).join(' + ')}</b> : <b className="falta">a escolher</b>}</div>
      <div className="com-l"><span>Quando</span>{quando ? <b>{quando}</b> : <b className="falta">a escolher</b>}</div>
      <div className="com-tot"><span>{duracao ? `Duração: ${fmtDur(duracao)}` : 'Total'}</span><b>{fmtBRL(total)}</b></div>
    </div>
  );
}

export default function AgendarPage() {
  const [barbeiros, setBarbeiros] = useState([]);
  const [servicos, setServicos]   = useState([]);
  const [loading, setLoading]     = useState(true);
  const [passo, setPasso]         = useState(0);
  const [barberId, setBarberId]   = useState(null);
  const [corteId, setCorteId]     = useState(null);
  const [extras, setExtras]       = useState([]);
  const [dia, setDia]             = useState(null);
  const [ocupados, setOcupados]   = useState(null);
  const [hora, setHora]           = useState(null);
  const [nome, setNome]           = useState('');
  const [fone, setFone]           = useState('');
  const [saving, setSaving]       = useState(false);
  const [erro, setErro]           = useState('');
  const [feito, setFeito]         = useState(false);

  useEffect(() => {
    Promise.all([supabase.rpc('agenda_publica_barbeiros'), supabase.rpc('agenda_publica_servicos')])
      .then(([b, s]) => {
        setBarbeiros(b.data ?? []); setServicos(s.data ?? []); setLoading(false);
        if ((b.data ?? []).length === 1) { setBarberId(b.data[0].id); setPasso(1); }
      });
  }, []);

  const carregaOcupados = () => {
    if (!barberId || !dia) return;
    setOcupados(null);
    supabase.rpc('horarios_ocupados', { p_barbeiro: barberId, p_data: dia })
      .then(({ data }) => setOcupados((data ?? []).map(o => [toMin(o.inicio), toMin(o.fim)])));
  };
  useEffect(carregaOcupados, [barberId, dia]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [passo]);

  const cortes   = servicos.filter(isCorte);
  const outros   = servicos.filter(s => !isCorte(s));
  const selIds   = [...(corteId ? [corteId] : []), ...extras];
  const combo    = servicos.filter(s => selIds.includes(s.id));
  const duracao  = combo.reduce((t, s) => t + Number(s.duracao), 0);
  const total    = combo.reduce((t, s) => t + Number(s.preco), 0);
  const barbeiro = barbeiros.find(b => b.id === barberId);

  const hoje = new Date();
  const dias = Array.from({ length: DIAS + 1 }, (_, i) => new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + i));
  const diaLabel = (ds) => {
    if (!ds) return '';
    const [y, m, d] = ds.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const rel = ds === toDate(hoje) ? 'Hoje' : ds === toDate(dias[1]) ? 'Amanhã' : WEEKDAYS[dt.getDay()];
    return `${rel}, ${d} de ${MONTHS[m - 1]}`;
  };

  // Inícios livres: o combo inteiro cabe no turno e não encosta em nenhum agendamento
  const agoraMin = dia === toDate(hoje) ? hoje.getHours() * 60 + hoje.getMinutes() : -1;
  const livres = !ocupados || !duracao ? [] : TURNOS.flatMap(([ini, fim]) => {
    const out = [];
    for (let t = ini; t + duracao <= fim; t += PASSO)
      if (t > agoraMin && !ocupados.some(([a, b]) => a < t + duracao && b > t)) out.push(t);
    return out;
  });
  useEffect(() => { if (hora !== null && !livres.includes(hora)) setHora(null); }, [livres.join(), hora]);
  const turnos = [
    ['Manhã', livres.filter(t => t < 12 * 60)],
    ['Tarde', livres.filter(t => t >= 12 * 60 && t < 18 * 60)],
    ['Noite', livres.filter(t => t >= 18 * 60)],
  ].filter(([, ts]) => ts.length);

  const quando   = dia && hora !== null ? `${diaLabel(dia)}, às ${toHora(hora)}` : '';
  const dadosOk  = nome.trim().length >= 2 && fone.replace(/\D/g, '').length >= 10;
  const podeIr   = [!!barberId, combo.length > 0, !!dia && hora !== null, dadosOk][passo];
  const botao    = [
    'Escolha um barbeiro',
    combo.length ? `Continuar com ${fmtDur(duracao)}` : 'Escolha pelo menos um serviço',
    hora !== null ? `Continuar com ${toHora(hora)}` : dia ? 'Escolha um horário' : 'Escolha o dia',
    saving ? 'Marcando…' : 'Marcar horário',
  ][passo];

  const toggleExtra = (id) => setExtras(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);

  const confirmar = async () => {
    if (!podeIr || saving) return;
    setSaving(true); setErro('');
    const { error } = await supabase.rpc('agendar_publico', {
      p_barbeiro: barberId, p_data: dia, p_horario: toHora(hora), p_servicos: selIds, p_nome: nome.trim(), p_fone: fone,
    });
    setSaving(false);
    if (error) {
      const cod = Object.keys(ERROS).find(k => error.message?.includes(k));
      console.error(error);
      if (cod === 'HORARIO_OCUPADO' || cod === 'HORARIO_PASSOU' || cod === 'FORA_DO_EXPEDIENTE') {
        setHora(null); carregaOcupados(); setPasso(2);
        setErro(ERROS[cod]);
        return;
      }
      setErro(cod ? ERROS[cod] : 'Não foi possível marcar agora. Confira sua internet e tente de novo.');
      return;
    }
    setFeito(true);
  };

  const avancar = () => { if (passo < 3) { setErro(''); setPasso(passo + 1); } else confirmar(); };

  if (feito) return (
    <div className="ag"><style>{CSS}</style>
      <div className="ag-wrap ok">
        <div className="ag-logo">NC BARBER</div>
        <div style={{ height: '2rem' }} />
        <div className="ok-selo" aria-hidden>✓</div>
        <h1 className="q">Horário marcado</h1>
        <p className="ok-dica">{nome.trim().split(' ')[0]}, seu horário já está na agenda do {barbeiro?.nome}. Tire um print desta tela para lembrar.</p>
        <Comanda barbeiro={barbeiro?.nome} combo={combo} quando={quando} duracao={duracao} total={total} />
        <p className="ok-dica">Chegue alguns minutos antes. Se não puder vir, avise a barbearia para liberar o horário para outro cliente.</p>
      </div>
    </div>
  );

  return (
    <div className="ag"><style>{CSS}</style>
      <div className="ag-wrap">
        <div className="ag-top">
          <div className="ag-logo">NC BARBER</div>
          {passo > 0 && <button className="ag-voltar" onClick={() => { setErro(''); setPasso(passo - 1); }}>‹ Voltar</button>}
        </div>

        <div className="prog" aria-label={`Passo ${passo + 1} de ${PASSOS.length}: ${PASSOS[passo]}`}>
          {PASSOS.map((p, i) => (
            <div key={p} className={`prog-i ${i < passo ? 'feito' : i === passo ? 'agora' : ''}`}>
              <div className="prog-bar" /><div className="prog-n">{i === passo ? `${i + 1}. ${p}` : ''}</div>
            </div>
          ))}
        </div>

        {loading ? <p className="q-ajuda">Carregando a agenda…</p>

        : passo === 0 ? <>
          <h1 className="q">Com quem você quer cortar?</h1>
          <p className="q-ajuda">Toque no barbeiro. Você vai ver só os horários livres dele.</p>
          <div className="barbs">
            {barbeiros.map(b => (
              <button key={b.id} className={`barb ${barberId === b.id ? 'on' : ''}`}
                onClick={() => { setBarberId(b.id); setHora(null); setPasso(1); }}>
                <span className="barb-av" style={{ background: b.cor || '#f59e0b' }}>{b.avatar || b.nome?.[0]}</span>
                <span className="barb-n">{b.nome}</span>
              </button>
            ))}
          </div>
        </>

        : passo === 1 ? <>
          <h1 className="q">O que vamos fazer?</h1>
          <p className="q-ajuda">Escolha o corte e some o que mais quiser. O tempo e o valor aparecem na comanda aqui embaixo.</p>

          <div className="grupo">Cabelo</div>
          <div className="grupo-ajuda">Escolha um. Toque de novo para tirar.</div>
          {cortes.map(s => (
            <button key={s.id} className={`svc ${corteId === s.id ? 'on' : ''}`} onClick={() => setCorteId(corteId === s.id ? null : s.id)} aria-pressed={corteId === s.id}>
              <span className="svc-i">{s.icone}</span>
              <span className="svc-txt"><div className="svc-n">{s.nome}</div><div className="svc-d">{s.duracao} min</div></span>
              <span className="svc-p">{fmtBRL(Number(s.preco))}</span>
              <span className="marca radio">{corteId === s.id ? '✓' : ''}</span>
            </button>
          ))}

          <div className="grupo">Adicionais</div>
          <div className="grupo-ajuda">Marque quantos quiser. Dá para vir só para a barba, por exemplo.</div>
          {outros.map(s => (
            <button key={s.id} className={`svc ${extras.includes(s.id) ? 'on' : ''}`} onClick={() => toggleExtra(s.id)} aria-pressed={extras.includes(s.id)}>
              <span className="svc-i">{s.icone}</span>
              <span className="svc-txt"><div className="svc-n">{s.nome}</div><div className="svc-d">+{s.duracao} min</div></span>
              <span className="svc-p">+{fmtBRL(Number(s.preco))}</span>
              <span className="marca check">{extras.includes(s.id) ? '✓' : ''}</span>
            </button>
          ))}
        </>

        : passo === 2 ? <>
          <h1 className="q">Qual dia fica bom?</h1>
          <p className="q-ajuda">Seu atendimento leva {fmtDur(duracao)}. Só aparecem os horários em que ele cabe inteiro na agenda do {barbeiro?.nome}.</p>
          <div className="dias">
            {dias.map((d, i) => (
              <button key={i} className={`dia ${dia === toDate(d) ? 'on' : ''}`} onClick={() => { setDia(toDate(d)); setErro(''); }}>
                <span className="dia-s">{i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : WEEKDAYS[d.getDay()]}</span>
                <span className="dia-n">{d.getDate()}</span>
                <span className="dia-m">{MONTHS[d.getMonth()]}</span>
              </button>
            ))}
          </div>
          {!dia ? null
            : !ocupados ? <p className="q-ajuda" style={{ marginTop: '1.4rem' }}>Buscando horários livres…</p>
            : !turnos.length ? <div className="vazio" style={{ marginTop: '1.4rem' }}>O {barbeiro?.nome} não tem horário livre em {diaLabel(dia).toLowerCase()} para esse atendimento. Tente outro dia ou outro barbeiro.</div>
            : turnos.map(([nomeT, ts]) => (
              <div key={nomeT}>
                <div className="turno">{nomeT}<small>{ts.length} {ts.length > 1 ? 'horários' : 'horário'}</small></div>
                <div className="horas">
                  {ts.map(t => <button key={t} className={`hora ${hora === t ? 'on' : ''}`} onClick={() => setHora(t)}>{toHora(t)}</button>)}
                </div>
              </div>
            ))}
        </>

        : <>
          <h1 className="q">Quase lá</h1>
          <p className="q-ajuda">Confira a comanda aqui embaixo e diga quem vem. O barbeiro usa o WhatsApp se precisar falar com você.</p>
          <label className="lbl" htmlFor="nome">Seu nome</label>
          <input id="nome" className="inp" placeholder="Como o barbeiro vai te chamar" value={nome} maxLength={60} onChange={e => setNome(e.target.value)} autoComplete="name" />
          <label className="lbl" htmlFor="fone">WhatsApp<small>Com DDD. Ex.: (61) 99999-1234</small></label>
          <input id="fone" className="inp" placeholder="(00) 00000-0000" value={fone} inputMode="tel" onChange={e => setFone(fmtFone(e.target.value))} autoComplete="tel" />
        </>}
      </div>

      {!loading && (
        <div className="rodape"><div className="rodape-in">
          {erro && <div className="err" role="alert">{erro}</div>}
          {passo > 0 && <Comanda barbeiro={barbeiro?.nome} combo={combo} quando={quando} duracao={duracao} total={total} />}
          {passo > 0 && <button className="btn" disabled={!podeIr || saving} onClick={avancar}>{botao}</button>}
        </div></div>
      )}
    </div>
  );
}
