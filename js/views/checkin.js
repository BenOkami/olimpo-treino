// Cartão "Prontidão do dia" da tela inicial: check-in rápido (sono, disposição, cansaço, dor)
// e hábitos da ficha com um toque (proteína, água, creatina).
import { S, setKV } from '../store.js';
import { todayISO, fmtNum, esc, num, toast } from '../util.js';
import { activeItemsFor } from '../schedule.js';
import { readiness, readinessAdvice, dayRecord, saveDay, habitTargets, habitStreak } from '../readiness.js';
import { $, $$, chips, bindChips, chipVal, sheet, field } from '../ui.js';
import { PAIN_AREAS } from '../defaults.js';

const LEVEL_COLOR = { high: 'var(--ok)', mid: 'var(--warn)', low: 'var(--danger)' };

function scoreRing(score, color) {
  const r = 30, c = 2 * Math.PI * r, f = score / 100;
  return `<div class="ready-ring"><svg viewBox="0 0 72 72"><circle cx="36" cy="36" r="${r}" fill="none" stroke="var(--chip)" stroke-width="7"/>
    <circle cx="36" cy="36" r="${r}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}"/></svg><b>${score}</b></div>`;
}

export function readinessCard(box) {
  const today = todayISO();
  const draw = () => {
    if (!box.isConnected) return;
    const rd = readiness(today);
    const rec = dayRecord(today) || {};
    const t = habitTargets();
    const planned = activeItemsFor(today).map(i => i.type);
    const adv = rd ? readinessAdvice(rd, planned) : null;
    const prot = rec.proteinG || 0, water = rec.waterCups || 0, meals = rec.meals || 0;
    const streaks = [['creatine', 'creatina'], ['protein', 'proteína'], ['water', 'água'], ['meals', 'refeições']]
      .map(([k, l]) => [l, habitStreak(k, today)]).filter(([, n]) => n >= 2);
    box.innerHTML = `
      <div class="row ready-head">
        ${rd ? scoreRing(rd.score, LEVEL_COLOR[rd.level]) : '<div class="ready-ring empty"><b>?</b></div>'}
        <div class="grow">
          <div class="small muted">Prontidão de hoje</div>
          <b class="ready-title">${rd ? esc(adv.title) : 'Como você acordou?'}</b>
          <p class="small">${rd ? esc(adv.text) : 'Faça o check-in de 20 segundos para o app ajustar a intensidade do treino de hoje.'}</p>
        </div>
      </div>
      ${rd?.reasons.length ? `<p class="small muted">Por quê: ${esc(rd.reasons.join(' · '))}</p>` : ''}
      <button class="btn ${rd ? 'secondary' : ''} block" id="ck-open">${rd ? 'Editar check-in' : 'Fazer check-in'}</button>
      <div class="habits">
        <div class="habit"><div class="row"><span class="grow">🍽️ Refeições <b>${meals}</b>/${t.meals}</span>
          ${meals ? '<button class="btn sm secondary" data-meal="-1" aria-label="Tirar uma refeição">−</button>' : ''}<button class="btn sm secondary" data-meal="1">+1 refeição</button></div>
          <div class="meal-dots">${[...Array(Math.max(t.meals, meals))].map((_, i) => `<i class="${i < meals ? 'on' : ''}"></i>`).join('')}</div></div>
        <div class="habit"><div class="row"><span class="grow">🥩 Proteína <b>${prot}</b>/${t.protein} g</span>
          <button class="btn sm secondary" data-prot="20">+20 g</button><button class="btn sm secondary" data-prot="40">+40 g</button></div>
          <div class="progress thin"><i style="width:${Math.min(100, prot / t.protein * 100)}%"></i></div></div>
        <div class="habit"><div class="row"><span class="grow">💧 Água <b>${water}</b>/${t.water} copos</span>
          ${water ? '<button class="btn sm secondary" data-water="-1" aria-label="Tirar um copo">−</button>' : ''}<button class="btn sm secondary" data-water="1">+1 copo</button></div>
          <div class="progress thin"><i style="width:${Math.min(100, water / t.water * 100)}%"></i></div></div>
        <div class="habit row"><span class="grow">⚡ Creatina (3–5 g)</span>
          <button class="btn sm ${rec.creatine ? '' : 'secondary'}" id="ck-crea">${rec.creatine ? '✓ Tomei hoje' : 'Marcar que tomei'}</button></div>
        ${streaks.length ? `<p class="small streaks">🔥 ${streaks.map(([l, n]) => `${l} há ${n} dias`).join(' · ')}</p>` : ''}
        <button class="link small muted" id="ck-targets">Ajustar metas diárias</button>
      </div>`;
    $('#ck-open', box).onclick = () => openCheckin(today, draw);
    $$('[data-prot]', box).forEach(b => b.onclick = async () => {
      await saveDay(today, { proteinG: Math.max(0, (dayRecord(today)?.proteinG || 0) + +b.dataset.prot) });
      draw();
    });
    $$('[data-water]', box).forEach(b => b.onclick = async () => {
      await saveDay(today, { waterCups: Math.max(0, (dayRecord(today)?.waterCups || 0) + +b.dataset.water) });
      draw();
    });
    $$('[data-meal]', box).forEach(b => b.onclick = async () => {
      await saveDay(today, { meals: Math.max(0, (dayRecord(today)?.meals || 0) + +b.dataset.meal) });
      draw();
    });
    $('#ck-crea', box).onclick = async () => { await saveDay(today, { creatine: !dayRecord(today)?.creatine }); draw(); };
    $('#ck-targets', box).onclick = () => editTargets(draw);
  };
  draw();
}

export function openCheckin(date, onDone) {
  const r = dayRecord(date) || {};
  const sleepOpts = [[5, '5h'], [6, '6h'], [7, '7h'], [8, '8h'], [9, '9h+']];
  const w = sheet(`
    <div class="row"><h2 class="grow">Check-in de hoje</h2><button class="icon-btn" data-close aria-label="Fechar">✕</button></div>
    <div class="field"><span>Quantas horas você dormiu?</span>${chips('ck-sleep', sleepOpts, r.sleepHours != null ? Math.min(9, Math.max(5, Math.round(r.sleepHours))) : null)}</div>
    ${field('Ou digite (ex.: 6,5)', `<input type="number" inputmode="decimal" step="0.5" id="ck-sleep-n" value="${r.sleepHours ?? ''}">`)}
    <div class="field"><span>Qualidade do sono</span>${chips('ck-q', [[1, '😫'], [2, '😕'], [3, '😐'], [4, '🙂'], [5, '😴✨']], r.sleepQuality)}</div>
    <div class="field"><span>Disposição</span>${chips('ck-e', [[1, 'Muito baixa'], [2, 'Baixa'], [3, 'Normal'], [4, 'Boa'], [5, 'Ótima']], r.energy)}</div>
    <div class="field"><span>Cansaço muscular</span>${chips('ck-s', [[1, 'Nenhum'], [2, 'Leve'], [3, 'Moderado'], [4, 'Alto'], [5, 'Muito alto']], r.soreness)}</div>
    <div class="field"><span>Alguma dor?</span>${chips('ck-pain', [['nenhuma', 'Nenhuma'], ...PAIN_AREAS], r.painAreas?.length ? r.painAreas : ['nenhuma'], true)}</div>
    <button class="btn block" id="ck-save">Salvar check-in</button>`);
  let lastPain = null;
  $('[data-chips="ck-pain"]', w).addEventListener('click', e => { lastPain = e.target.closest('.chip')?.dataset.v; }, true);
  bindChips(w, (n, v) => {
    if (n === 'ck-sleep') $('#ck-sleep-n', w).value = v;
    if (n === 'ck-pain' && v.includes('nenhuma') && v.length > 1) {
      $$('[data-chips="ck-pain"] .chip', w).forEach(c => c.classList.toggle('on', lastPain === 'nenhuma' ? c.dataset.v === 'nenhuma' : c.classList.contains('on') && c.dataset.v !== 'nenhuma'));
    }
  });
  $('#ck-save', w).onclick = async () => {
    const pain = chipVal(w, 'ck-pain');
    await saveDay(date, {
      sleepHours: num($('#ck-sleep-n', w).value),
      sleepQuality: +chipVal(w, 'ck-q') || null,
      energy: +chipVal(w, 'ck-e') || null,
      soreness: +chipVal(w, 'ck-s') || null,
      painAreas: pain.length ? pain : ['nenhuma'],
    });
    w.remove(); toast('Check-in salvo'); onDone?.();
  };
}

function editTargets(onDone) {
  const t = habitTargets();
  const w = sheet(`
    <div class="row"><h2 class="grow">Metas diárias</h2><button class="icon-btn" data-close aria-label="Fechar">✕</button></div>
    <p class="small muted">Sugestão da ficha para ${fmtNum(t.kg, 1)} kg: proteína 1,6–2,2 g por kg (${Math.round(t.kg * 1.6)}–${Math.round(t.kg * 2.2)} g) e cerca de 35 ml de água por kg.</p>
    ${field('Proteína por dia (g)', `<input type="number" inputmode="numeric" id="tg-p" value="${t.protein}">`)}
    ${field('Água por dia (copos de 250 ml)', `<input type="number" inputmode="numeric" id="tg-w" value="${t.water}">`)}
    ${field('Refeições por dia', `<input type="number" inputmode="numeric" id="tg-m" value="${t.meals}">`)}
    <button class="btn block" id="tg-save">Salvar metas</button>`);
  $('#tg-save', w).onclick = async () => {
    await setKV('profile', { ...S.profile, proteinTarget: num($('#tg-p', w).value) || '', waterTarget: num($('#tg-w', w).value) || '', mealsTarget: num($('#tg-m', w).value) || '' });
    w.remove(); toast('Metas atualizadas'); onDone?.();
  };
}
