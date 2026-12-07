// Coach com IA: monta um resumo compacto dos dados (sem o nome) e conversa com a função "coach" do Supabase.
import { S } from './store.js';
import { CLOUD } from './cloud-config.js';
import { accessToken } from './cloud.js';
import { todayISO, addDays, weekStart, DAY_SHORT, fmtPace, fmtNum } from './util.js';
import { itemsFor, labelOf, statusOf } from './schedule.js';
import { strengthVolume, exerciseNames, personalRecords } from './analysis.js';
import { habitSummary, readiness } from './readiness.js';
import { GOALS, LEVELS, MEASURES } from './defaults.js';

const HISTORY_KEY = 'coach-history';
export const history = () => { try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; } catch { return []; } };
const saveHistory = h => localStorage.setItem(HISTORY_KEY, JSON.stringify(h.slice(-40)));
export const clearHistory = () => localStorage.removeItem(HISTORY_KEY);

function session(s) {
  const base = { data: s.date, rpe: s.rpe || undefined };
  if (s.kind === 'strength') {
    const t = S.templates.strength[s.ref];
    return { ...base, tipo: 'musculação', treino: t?.name || s.ref, duracaoMin: Math.round((s.durationSec || 0) / 60), volumeKg: Math.round(strengthVolume(s)),
      exercicios: (s.exercises || []).filter(e => e.sets.some(x => x.done)).map(e => `${e.name}: ${e.sets.filter(x => x.done).map(x => `${x.load || 0}${e.unit === 's' ? '' : 'kg'}x${x.reps}${e.unit === 's' ? 's' : ''}`).join(', ')}`) };
  }
  if (s.kind === 'run') return { ...base, tipo: 'corrida', treino: s.runType, km: +(s.distanceKm || 0).toFixed(2), tempoMin: Math.round((s.durationSec || 0) / 60), ritmo: `${fmtPace(s.avgPaceSec)}/km`, fcMedia: s.hrAvg || undefined, modalidade: s.modality };
  if (s.kind === 'cardio') return { ...base, tipo: 'cardio', atividade: s.cardioType, min: Math.round((s.durationSec || 0) / 60), km: s.distanceKm || undefined };
  return { ...base, tipo: 'descanso', atividades: s.activities };
}

export function buildContext() {
  const today = todayISO(), p = S.profile, ws = weekStart(today);
  const kg = [...S.body].reverse().find(b => b.weight)?.weight || +p.weightKg || undefined;
  return {
    hoje: today,
    perfil: {
      objetivo: GOALS.find(g => g[0] === p.goal)?.[1], nivel: LEVELS.find(l => l[0] === p.experience)?.[1],
      idade: p.birthYear ? new Date().getFullYear() - +p.birthYear : undefined, alturaCm: +p.heightCm || undefined, pesoKg: kg, sexo: p.sex || undefined,
    },
    semana: [...Array(7)].map((_, i) => {
      const d = addDays(ws, i);
      return { dia: DAY_SHORT[i], data: d, plano: itemsFor(d).map(it => `${labelOf(it).title} (${statusOf(it, today)})`) };
    }),
    ficha: Object.fromEntries(Object.entries(S.templates.strength).map(([k, t]) => [k, {
      nome: t.name, grupos: t.groups,
      exercicios: t.exercises.map(e => `${e.name} ${e.sets}x${e.repMin}${e.repMax !== e.repMin ? `-${e.repMax}` : ''}${e.unit === 's' ? 's' : ''}${e.note ? ` [${e.note}]` : ''}`),
    }])),
    treinosUltimas4Semanas: S.sessions.filter(s => s.date >= addDays(today, -28)).map(session),
    recordes: exerciseNames().map(n => { const r = personalRecords(n); return r && r.unit !== 's' ? `${n}: ${r.maxLoad.value}kg x${r.maxLoad.reps} (${r.maxLoad.date})` : null; }).filter(Boolean).slice(0, 25),
    corpo: S.body.slice(-6).map(b => ({ data: b.date, pesoKg: b.weight || undefined,
      medidasCm: Object.fromEntries(MEASURES.filter(([k]) => b.measures?.[k]).map(([k, l]) => [l, b.measures[k]])) })),
    recuperacao14dias: S.recovery.filter(r => r.date >= addDays(today, -14)).map(r => ({
      data: r.date, sonoH: r.sleepHours, qualidadeSono: r.sleepQuality, disposicao: r.energy, cansaco: r.soreness,
      dores: r.painAreas?.filter(a => a !== 'nenhuma'), proteinaG: r.proteinG, aguaCopos: r.waterCups, creatina: r.creatine,
    })),
    habitos7dias: habitSummary(7),
    prontidaoHoje: readiness(today),
  };
}

async function call(payload) {
  if (!CLOUD.url) throw new Error('A nuvem não está configurada.');
  const t = await accessToken();
  if (!t) throw new Error('Entre na sua conta da nuvem (Perfil → Nuvem) para usar o coach.');
  let r;
  try {
    r = await fetch(`${CLOUD.url}/functions/v1/coach`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CLOUD.key, Authorization: `Bearer ${t}` }, body: JSON.stringify(payload),
    });
  } catch { throw new Error('Sem conexão com a internet.'); }
  const b = await r.json().catch(() => ({}));
  if (r.status === 404) throw new Error('A função "coach" ainda não foi publicada no Supabase.');
  if (!r.ok) throw new Error(b.error || `Erro ${r.status} no coach`);
  return b;
}

// Envia a pergunta com as últimas mensagens da conversa; guarda a resposta no histórico
export async function ask(question, mode = 'chat') {
  const h = [...history(), { role: 'user', content: question, at: Date.now() }];
  saveHistory(h);
  const msgs = h.slice(-10).map(({ role, content }) => ({ role, content }));
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  const r = await call({ action: 'chat', mode, messages: msgs, context: buildContext() });
  saveHistory([...h, { role: 'assistant', content: r.text, at: Date.now() }]);
  return r;
}

// Reduz a foto para o envio (custa menos e já basta para comparar)
function shrink(dataUrl, max = 900) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const sc = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.8).split(',')[1]);
    };
    img.src = dataUrl;
  });
}

export async function comparePhotos(pose, a, b) {
  const images = [];
  for (const rec of [a, b]) images.push({ date: rec.date, weight: rec.weight || undefined, data: await shrink(rec.photos[pose]) });
  const r = await call({ action: 'photos', pose, images, context: buildContext() });
  saveHistory([...history(),
    { role: 'user', content: `Compare minhas fotos (${pose}): ${a.date} × ${b.date}`, at: Date.now() },
    { role: 'assistant', content: r.text, at: Date.now() }]);
  return r;
}

export const fmtKg = v => `${fmtNum(v, 1)} kg`;
