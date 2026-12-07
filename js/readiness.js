// Prontidão do dia (0–100) e hábitos diários da ficha (proteína, creatina, água, sono).
// Tudo fica no registro de recuperação da data, que já sincroniza com a nuvem.
// É uma orientação de treino baseada nos seus registros, não uma avaliação de saúde.
import { S, put } from './store.js';
import { todayISO, addDays, fmtNum, sum } from './util.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const dayRecord = (date = todayISO()) => S.recovery.find(r => r.date === date) || null;

export async function saveDay(date, patch) {
  const r = { ...(dayRecord(date) || { date }), ...patch };
  return put('recovery', r);
}

/* ---------- hábitos ---------- */

function bodyWeight() {
  const w = [...S.body].reverse().find(b => b.weight)?.weight;
  return w || +S.profile.weightKg || 75;
}

// Metas diárias: proteína 2,0 g/kg (faixa da ficha 1,6–2,2), água 35 ml/kg em copos de 250 ml, 5 refeições
export function habitTargets() {
  const kg = bodyWeight();
  return {
    protein: +S.profile.proteinTarget || Math.round(kg * 2),
    water: +S.profile.waterTarget || Math.round(kg * 35 / 250),
    meals: +S.profile.mealsTarget || 5,
    kg,
  };
}

const metOn = (r, key, t) => key === 'creatine' ? !!r?.creatine
  : key === 'protein' ? (r?.proteinG || 0) >= t.protein
    : key === 'water' ? (r?.waterCups || 0) >= t.water
      : key === 'meals' ? (r?.meals || 0) >= t.meals
      : key === 'sleep' ? (r?.sleepHours || 0) >= 7 : false;

// Dias seguidos cumprindo o hábito (conta a partir de hoje, ou de ontem se hoje ainda não foi cumprido)
export function habitStreak(key, date = todayISO()) {
  const t = habitTargets();
  let d = metOn(dayRecord(date), key, t) ? date : addDays(date, -1), n = 0;
  while (metOn(dayRecord(d), key, t) && n < 365) { n++; d = addDays(d, -1); }
  return n;
}

export function habitSummary(days = 7, date = todayISO()) {
  const t = habitTargets();
  const recs = [...Array(days)].map((_, i) => dayRecord(addDays(date, -i))).filter(Boolean);
  const avgOf = k => { const v = recs.map(r => r[k]).filter(x => x != null && x !== ''); return v.length ? sum(v) / v.length : null; };
  return {
    days, logged: recs.length,
    proteinAvg: avgOf('proteinG'), proteinDays: recs.filter(r => metOn(r, 'protein', t)).length,
    creatineDays: recs.filter(r => r.creatine).length,
    waterAvg: avgOf('waterCups'), waterDays: recs.filter(r => metOn(r, 'water', t)).length,
    mealsAvg: avgOf('meals'), mealsDays: recs.filter(r => metOn(r, 'meals', t)).length,
    sleepAvg: avgOf('sleepHours'), targets: t,
  };
}

/* ---------- prontidão ---------- */

const sessionLoad = s => (s.durationSec || 0) / 60 * (s.rpe || 6);
const loadIn = (from, to) => sum(S.sessions.filter(s => s.kind !== 'rest' && s.date >= from && s.date <= to).map(sessionLoad));

function trainingStreak(date) {
  let n = 0, d = addDays(date, -1);
  while (S.sessions.some(s => s.kind !== 'rest' && s.date === d) && n < 30) { n++; d = addDays(d, -1); }
  return n;
}

export function readiness(date = todayISO()) {
  const r = dayRecord(date);
  if (!r || (r.sleepHours == null && !r.energy && !r.soreness)) return null; // ainda sem check-in
  const reasons = [];
  let total = 0, weight = 0;
  const add = (v, w) => { total += v * w; weight += w; };

  if (r.sleepHours != null) {
    add(clamp((r.sleepHours - 4) / 3.5, 0, 1), 30);
    if (r.sleepHours < 6.5) reasons.push(`sono curto (${fmtNum(r.sleepHours, 1)} h)`);
  }
  if (r.sleepQuality) { add((r.sleepQuality - 1) / 4, 10); if (r.sleepQuality <= 2) reasons.push('sono de baixa qualidade'); }
  if (r.energy) { add((r.energy - 1) / 4, 20); if (r.energy <= 2) reasons.push('disposição baixa'); }
  if (r.soreness) { add((5 - r.soreness) / 4, 20); if (r.soreness >= 4) reasons.push('cansaço muscular alto'); }
  let score = weight ? total / weight * 100 : 70;

  // carga recente: últimos 7 dias contra a média semanal das últimas 4 semanas
  const firstDate = S.sessions.find(s => s.kind !== 'rest')?.date;
  if (firstDate && firstDate <= addDays(date, -21)) {
    const acute = loadIn(addDays(date, -7), addDays(date, -1));
    const chronic = loadIn(addDays(date, -28), addDays(date, -1)) / 4;
    const ratio = chronic > 0 ? acute / chronic : 1;
    if (ratio > 1.5) { score -= 15; reasons.push('carga da semana bem acima do habitual'); }
    else if (ratio > 1.3) { score -= 7; reasons.push('carga da semana acima do habitual'); }
  }
  const streak = trainingStreak(date);
  if (streak >= 5) { score -= 10; reasons.push(`${streak} dias seguidos treinando`); }
  const yRpe = Math.max(0, ...S.sessions.filter(s => s.date === addDays(date, -1) && s.rpe).map(s => s.rpe));
  if (yRpe >= 9) { score -= 5; reasons.push('treino de ontem muito intenso'); }
  const pain = (r.painAreas || []).some(a => a !== 'nenhuma');
  if (pain) { score = Math.min(score, 50); reasons.unshift('dor relatada'); }

  score = Math.round(clamp(score, 0, 100));
  const level = score >= 75 ? 'high' : score >= 55 ? 'mid' : 'low';
  return { score, level, reasons, pain };
}

// Texto da recomendação considerando o que está planejado para o dia
export function readinessAdvice(rd, plannedTypes = []) {
  const strength = plannedTypes.includes('strength'), run = plannedTypes.includes('run'), cardio = plannedTypes.includes('cardio');
  const restDay = !strength && !run && !cardio;
  if (rd.level === 'high') return {
    title: restDay ? 'Bem recuperado' : 'Pronto para treino pesado',
    text: restDay ? 'Dia de descanso no plano. Aproveite para recuperar ainda mais.' : 'Busque a progressão de hoje: mais uma repetição ou mais carga, com boa execução.',
  };
  if (rd.level === 'mid') return {
    title: restDay ? 'Recuperação moderada' : 'Treino moderado',
    text: restDay ? 'Descanse bem hoje; uma caminhada leve ajuda.'
      : `${strength ? 'Mantenha as cargas da última vez e deixe 2–3 repetições em reserva. ' : ''}${run ? 'Corra em ritmo confortável, sem forçar o tempo. ' : ''}${cardio ? 'Cardio em intensidade leve.' : ''}`.trim(),
  };
  return {
    title: restDay ? 'Priorize a recuperação' : 'Dia leve',
    text: rd.pain ? 'Você relatou dor: evite carregar a região e, se a dor persistir, procure um profissional de saúde.'
      : restDay ? 'Durma bem, hidrate-se e bata a proteína do dia.'
        : `${strength ? 'Tire uma série dos exercícios principais e não vá até a falha — ou troque por mobilidade. ' : ''}${run ? 'Faça a corrida mais curta e leve, ou só uma caminhada. ' : ''}${cardio ? 'Cardio bem leve, 20–30 min.' : ''}`.trim(),
  };
}
