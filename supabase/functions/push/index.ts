// Olimpo · função "push" (Supabase Edge Function): lembretes por notificação.
// Publicar com a verificação de JWT DESLIGADA: o agendamento (pg_cron) chama sem login, com a senha x-cron-secret;
// as ações do app conferem o usuário pelo token de login.
// As chaves de envio (VAPID) são geradas aqui na primeira vez e guardadas em app_secrets.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const APP_URL = 'https://benokami.github.io/olimpo-treino/';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (message: string, status = 400) => json({ error: message }, status);

async function secret(key: string): Promise<string | null> {
  const { data } = await admin.from('app_secrets').select('value').eq('key', key).maybeSingle();
  return data?.value ?? null;
}

let keys: { publicKey: string; privateKey: string } | null = null;
async function vapid() {
  if (keys) return keys;
  let pub = await secret('vapid_public'), priv = await secret('vapid_private');
  if (!pub || !priv) {
    const k = webpush.generateVAPIDKeys();
    await admin.from('app_secrets').upsert([{ key: 'vapid_public', value: k.publicKey }, { key: 'vapid_private', value: k.privateKey }]);
    pub = k.publicKey; priv = k.privateKey;
  }
  keys = { publicKey: pub, privateKey: priv };
  webpush.setVapidDetails(APP_URL, pub, priv);
  return keys;
}

async function send(sub: any, payload: Record<string, unknown>) {
  await vapid();
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 3600 });
    return true;
  } catch (e: any) {
    // aparelho desinstalou o app ou revogou a permissão
    if (e?.statusCode === 404 || e?.statusCode === 410) await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    return false;
  }
}

// Data e hora locais do usuário
function localNow(tz: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false })
    .formatToParts(new Date()).map(p => [p.type, p.value]));
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday); // segunda = 0
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: (+parts.hour % 24) * 60 + +parts.minute, dow, day: +parts.day };
}
const toMin = (hhmm: string) => { const [h, m] = (hhmm || '').split(':').map(Number); return isFinite(h) ? h * 60 + (m || 0) : -1; };

async function dayRecord(userId: string, date: string) {
  const { data } = await admin.from('records').select('data').eq('user_id', userId).eq('store', 'recovery').eq('deleted', false).eq('data->>date', date).limit(1);
  return data?.[0]?.data ?? null;
}

// Quais lembretes cabem agora para esta inscrição
async function due(sub: any) {
  const p = sub.prefs || {}, now = localNow(sub.tz || 'America/Sao_Paulo'), sent = sub.last_sent || {}, out: any[] = [];
  const inWindow = (t: string) => { const m = toMin(t); return m >= 0 && now.minutes >= m && now.minutes < m + 15; };
  const fresh = (k: string) => sent[k] !== now.date;
  const today = p.week?.[now.dow] ?? null;

  if (p.workout?.on && inWindow(p.workout.time) && fresh('workout') && today)
    out.push(['workout', { title: 'Hora de treinar 🏛️', body: `Hoje: ${today}`, url: '#/inicio' }]);
  if (p.checkin?.on && inWindow(p.checkin.time) && fresh('checkin')) {
    const r = await dayRecord(sub.user_id, now.date);
    if (!r?.sleepHours && !r?.energy) out.push(['checkin', { title: 'Bom dia! Como você acordou?', body: 'Check-in de 20 segundos para ajustar o treino de hoje.', url: '#/inicio' }]);
  }
  if (p.creatine?.on && inWindow(p.creatine.time) && fresh('creatine')) {
    const r = await dayRecord(sub.user_id, now.date);
    if (!r?.creatine) out.push(['creatine', { title: 'Creatina ⚡', body: 'Já tomou os 3–5 g de hoje? Marque no app.', url: '#/inicio' }]);
  }
  if (p.weigh?.on && now.dow === (p.weigh.dow ?? 0) && inWindow(p.weigh.time) && fresh('weigh'))
    out.push(['weigh', { title: 'Pesagem da semana ⚖️', body: 'Registre seu peso e medidas em jejum.', url: '#/corpo' }]);
  if (p.photo?.on && now.day === 1 && inWindow(p.photo.time) && fresh('photo'))
    out.push(['photo', { title: 'Foto de evolução do mês 📸', body: 'Mesma luz, mesma posição: frente, lado e costas.', url: '#/corpo' }]);
  return { now, out };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let body: any;
  try { body = await req.json(); } catch { return fail('Pedido inválido'); }

  try {
    if (body.action === 'key') return json({ publicKey: (await vapid()).publicKey });

    // Chamado pelo agendamento a cada 15 minutos
    if (body.action === 'tick') {
      if (!req.headers.get('x-cron-secret') || req.headers.get('x-cron-secret') !== await secret('cron_secret')) return fail('Não autorizado', 401);
      const { data: subs } = await admin.from('push_subscriptions').select('*');
      let sentCount = 0;
      for (const sub of subs ?? []) {
        const { now, out } = await due(sub);
        if (!out.length) continue;
        const last = { ...(sub.last_sent || {}) };
        for (const [k, payload] of out) { if (await send(sub, payload)) { last[k] = now.date; sentCount++; } }
        await admin.from('push_subscriptions').update({ last_sent: last }).eq('endpoint', sub.endpoint);
      }
      return json({ ok: true, sent: sentCount });
    }

    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: auth } = await admin.auth.getUser(jwt);
    const user = auth?.user;
    if (!user) return fail('Entre na sua conta do Olimpo primeiro.', 401);

    switch (body.action) {
      case 'subscribe': {
        const s = body.subscription;
        if (!s?.endpoint || !s?.keys?.p256dh || !s?.keys?.auth) return fail('Inscrição inválida');
        const { error } = await admin.from('push_subscriptions').upsert({
          endpoint: s.endpoint, user_id: user.id, p256dh: s.keys.p256dh, auth: s.keys.auth,
          prefs: body.prefs || {}, tz: body.tz || 'America/Sao_Paulo', updated_at: new Date().toISOString(),
        });
        if (error) throw new Error(error.message);
        return json({ ok: true });
      }
      case 'unsubscribe':
        await admin.from('push_subscriptions').delete().eq('endpoint', body.endpoint ?? '').eq('user_id', user.id);
        return json({ ok: true });
      case 'test': {
        const { data: subs } = await admin.from('push_subscriptions').select('*').eq('user_id', user.id);
        let ok = 0;
        for (const sub of subs ?? []) if (await send(sub, { title: 'Olimpo 🏛️', body: 'Lembretes ativados! É assim que eles vão aparecer.', url: '#/inicio' })) ok++;
        return json({ ok: ok > 0, devices: ok });
      }
      default:
        return fail('Ação desconhecida');
    }
  } catch (e) {
    return fail((e as Error).message || 'Erro nos lembretes', 500);
  }
});
