// Lembretes por notificação (Web Push). No iPhone só funciona com o app aberto pelo ícone da tela de início.
// O servidor (função "push" no Supabase) decide a hora de enviar; aqui ficam a permissão e as preferências.
import { CLOUD } from './cloud-config.js';
import { accessToken } from './cloud.js';
import { planDaysFor, dayItems, labelOf } from './schedule.js';
import { todayISO, addDays, weekStart } from './util.js';

const PREFS_KEY = 'reminder-prefs', ON_KEY = 'reminders-on';
export const DEFAULT_PREFS = {
  workout: { on: true, time: '07:00' },
  checkin: { on: true, time: '07:30' },
  creatine: { on: true, time: '12:00' },
  weigh: { on: true, dow: 0, time: '07:00' },
  photo: { on: true, time: '08:00' },
};
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
export const prefs = () => ({ ...DEFAULT_PREFS, ...read(PREFS_KEY, {}) });
export const enabled = () => localStorage.getItem(ON_KEY) === '1';
export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';

async function call(action, payload = {}, auth = true) {
  const headers = { 'Content-Type': 'application/json', apikey: CLOUD.key };
  if (auth) {
    const t = await accessToken();
    if (!t) throw new Error('Entre na sua conta da nuvem (Perfil → Nuvem) para usar os lembretes.');
    headers.Authorization = `Bearer ${t}`;
  }
  let r;
  try { r = await fetch(`${CLOUD.url}/functions/v1/push`, { method: 'POST', headers, body: JSON.stringify({ action, ...payload }) }); }
  catch { throw new Error('Sem conexão com a internet.'); }
  const b = await r.json().catch(() => ({}));
  if (r.status === 404) throw new Error('A função "push" ainda não foi publicada no Supabase.');
  if (!r.ok) throw new Error(b.error || `Erro ${r.status} nos lembretes`);
  return b;
}

// O que está planejado em cada dia desta semana, para o texto do lembrete do treino
function weekLabels() {
  const ws = weekStart(todayISO());
  return [...Array(7)].map((_, i) => {
    const d = addDays(ws, i);
    const items = dayItems(planDaysFor(d)[i]).filter(x => x.type !== 'rest');
    if (!items.length) return null;
    return items.map(it => { const l = labelOf(it); return it.type === 'strength' && l.sub ? `${l.title} — ${l.sub}` : l.title; }).join(' + ');
  });
}

const b64ToBytes = b64 => {
  const s = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, c => c.charCodeAt(0));
};

async function register(sub) {
  await call('subscribe', { subscription: sub.toJSON(), prefs: { ...prefs(), week: weekLabels() }, tz: tz() });
}

export async function enable() {
  if (!supported()) throw new Error(isIOS() ? 'Atualize o iPhone para o iOS 16.4 ou mais novo para receber lembretes.' : 'Este navegador não aceita notificações.');
  if (isIOS() && !isStandalone()) throw new Error('No iPhone, abra o Olimpo pelo ícone da tela de início (não pelo Safari) para ativar os lembretes.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notificações bloqueadas. No iPhone: Ajustes → Notificações → Olimpo → Permitir.');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await call('key', {}, false);
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
  await register(sub);
  localStorage.setItem(ON_KEY, '1');
}

export async function disable() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) { await call('unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
  localStorage.removeItem(ON_KEY);
}

export async function savePrefs(p) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  if (enabled()) await refresh();
}

// Ao abrir o app: atualiza a semana e as preferências no servidor
export async function refresh() {
  if (!enabled() || !supported()) return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) { localStorage.removeItem(ON_KEY); return; }
  await register(sub);
}

export const sendTest = () => call('test');
