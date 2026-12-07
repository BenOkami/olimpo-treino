// Tela do Coach com IA: conversa, perguntas prontas e comparação de fotos de evolução.
import { S } from '../store.js';
import { esc, fmtDate, toast } from '../util.js';
import { $, $$ } from '../ui.js';
import * as cloud from '../cloud.js';
import * as coach from '../coach.js';
import { POSES } from '../defaults.js';

const PROMPTS = [
  ['week', 'Analise minha semana de treino'],
  ['chat', 'Como devo progredir no supino inclinado?'],
  ['chat', 'Hoje estou cansado. Como ajusto o treino?'],
  ['chat', 'Minha alimentação bate a proteína da ficha?'],
];

// Formatação simples da resposta: negrito, listas e parágrafos
function md(text) {
  const lines = esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split('\n');
  let html = '', list = false;
  for (const l of lines) {
    const item = l.match(/^\s*(?:[-•*]|\d+[.)])\s+(.*)/);
    if (item) { if (!list) { html += '<ul>'; list = true; } html += `<li>${item[1]}</li>`; continue; }
    if (list) { html += '</ul>'; list = false; }
    if (l.trim()) html += `<p>${l.replace(/^#+\s*/, '')}</p>`;
  }
  return html + (list ? '</ul>' : '');
}

function photoPair() {
  const recs = S.body.filter(b => b.photos && Object.values(b.photos).some(Boolean));
  for (const [pose] of POSES) {
    const withPose = recs.filter(r => r.photos[pose]);
    if (withPose.length >= 2) return { pose, a: withPose[0], b: withPose.at(-1) };
  }
  return null;
}

export function render(el) {
  if (!cloud.status().user) {
    el.innerHTML = `<section class="card coach-head"><h2>🏛️ Coach Olimpo</h2>
      <p>O coach analisa seus treinos, cargas, corridas, recuperação e fotos para responder suas dúvidas.</p>
      <p class="small muted">Para usar, entre na sua conta da nuvem em Perfil → Nuvem.</p>
      <a class="btn block" href="#/perfil">Ir para o Perfil</a></section>`;
    return;
  }
  const pair = photoPair();
  const draw = (pending = '') => {
    const h = coach.history();
    el.innerHTML = `
      <section class="card coach-head">
        <h2>🏛️ Coach Olimpo</h2>
        <p class="small muted">Pergunte sobre seu treino. O coach usa seus registros para responder.</p>
        <div class="coach-prompts">${PROMPTS.map(([m, q], i) => `<button class="chip" data-q="${i}">${esc(q)}</button>`).join('')}
          ${pair ? `<button class="chip" id="c-photos">📸 Compare minhas fotos (${fmtDate(pair.a.date)} × ${fmtDate(pair.b.date)})</button>` : ''}</div>
      </section>
      <div class="chat" id="chat">
        ${h.length ? h.map(m => `<div class="bubble ${m.role}">${m.role === 'assistant' ? md(m.content) : `<p>${esc(m.content)}</p>`}</div>`).join('')
          : '<p class="small muted center">Comece com uma das perguntas acima ou escreva a sua.</p>'}
        ${pending ? `<div class="bubble user"><p>${esc(pending)}</p></div><div class="bubble assistant typing"><span></span><span></span><span></span></div>` : ''}
      </div>
      <form class="chat-input" id="c-form">
        <textarea id="c-text" rows="1" placeholder="Pergunte ao coach…" ${pending ? 'disabled' : ''}></textarea>
        <button class="btn" ${pending ? 'disabled' : ''} aria-label="Enviar">➤</button>
      </form>
      <div class="row coach-foot"><p class="small muted grow">Seus dados de treino (sem o seu nome) são enviados ao Claude, da Anthropic, só para gerar a resposta. O coach não substitui um profissional de saúde.</p>
        ${h.length ? '<button class="link small muted" id="c-clear">Limpar conversa</button>' : ''}</div>`;
    const chat = $('#chat', el);
    chat.lastElementChild?.scrollIntoView({ block: 'end' });
    const send = async (q, mode = 'chat') => {
      if (!q.trim()) return;
      draw(q);
      try { await coach.ask(q.trim(), mode); draw(); }
      catch (e) { toast(e.message); draw(); }
    };
    $('#c-form', el).onsubmit = e => { e.preventDefault(); send($('#c-text', el).value); };
    $('#c-text', el).onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(e.target.value); } };
    $$('[data-q]', el).forEach(b => b.onclick = () => { const [m, q] = PROMPTS[+b.dataset.q]; send(q, m); });
    $('#c-photos', el)?.addEventListener('click', async () => {
      draw('Compare minhas fotos de evolução');
      try { await coach.comparePhotos(pair.pose, pair.a, pair.b); draw(); }
      catch (e) { toast(e.message); draw(); }
    });
    $('#c-clear', el)?.addEventListener('click', () => { if (confirm('Apagar a conversa com o coach neste aparelho?')) { coach.clearHistory(); draw(); } });
  };
  draw();
}
