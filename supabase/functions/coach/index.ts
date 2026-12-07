// Olimpo · função "coach" (Supabase Edge Function): coach de treino com o Claude.
// Segredo necessário (Edge Functions → Secrets): ANTHROPIC_API_KEY.
// Pode publicar com a verificação de JWT ligada ou desligada; a função confere o usuário pelo token de login.
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
const MODEL = 'claude-opus-5-5';
const DAILY_LIMIT = 40; // perguntas por dia por pessoa

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (message: string, status = 400) => json({ error: message }, status);

const SYSTEM = `Você é o Coach do Olimpo, um app de treino (musculação, corrida e cardio) com estética da Grécia Antiga.
Fale em português do Brasil, de forma direta, motivadora e prática, como um bom treinador. Pode usar um toque de inspiração grega com moderação, sem exageros.

Você recebe um resumo dos dados reais do usuário em JSON (perfil, ficha da semana, treinos recentes com cargas e repetições, corridas, corpo, recuperação, hábitos e prontidão do dia). Baseie as respostas nesses dados e cite números concretos quando ajudarem. Se faltar informação, diga o que falta e como registrar no app.

Regras:
- Segurança primeiro: progressões graduais (cargas e volume de corrida sobem aos poucos). Nunca mude o plano do usuário por conta própria; sugira e explique.
- Não diagnostique lesões, doenças ou condições médicas. Diante de dor persistente, sintomas fora do comum ou questões de saúde, recomende procurar um profissional de saúde.
- Não prescreva medicamentos nem doses de suplementos além do que já está na ficha do usuário (ex.: creatina 3–5 g/dia); para dieta detalhada, sugira um nutricionista.
- Respeite a ficha do usuário (técnicas como drop-set e rest-pause, descansos, faixas de repetição) ao sugerir ajustes.
- Respostas curtas e escaneáveis: comece pela conclusão; use listas curtas quando houver passos. Evite tabelas grandes.`;

const PHOTO_TASK = `Compare as duas fotos de evolução corporal (mesma pose; a primeira é a mais antiga).
- Aponte mudanças visuais aparentes (definição, volume muscular, postura, proporções), com cuidado e sem inventar.
- Diga também o que não mostra mudança visível.
- Não estime percentual de gordura nem afirme ganho de músculo ou perda de gordura só pela foto; diferenças de luz, ângulo, distância e horário influenciam muito.
- Relacione com os dados de peso e medidas do resumo, se houver, e termine com 1–2 dicas para as próximas fotos ficarem comparáveis.`;

async function allowance(userId: string) {
  const day = new Date().toISOString().slice(0, 10);
  const { data } = await admin.from('coach_usage').select('count').eq('user_id', userId).eq('day', day).maybeSingle();
  const used = data?.count ?? 0;
  if (used >= DAILY_LIMIT) return { ok: false, used };
  await admin.from('coach_usage').upsert({ user_id: userId, day, count: used + 1 });
  return { ok: true, used: used + 1 };
}

function textOf(resp: Anthropic.Beta.BetaMessage) {
  return resp.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map(b => b.text).join('\n').trim();
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (!Deno.env.get('ANTHROPIC_API_KEY')) return fail('Configure o segredo ANTHROPIC_API_KEY na função "coach".', 500);
  let body: any;
  try { body = await req.json(); } catch { return fail('Pedido inválido'); }

  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: auth } = await admin.auth.getUser(jwt);
  const user = auth?.user;
  if (!user) return fail('Entre na sua conta do Olimpo primeiro.', 401);

  const quota = await allowance(user.id);
  if (!quota.ok) return fail(`Você já usou as ${DAILY_LIMIT} perguntas de hoje. Volte amanhã!`, 429);

  const context = `Resumo dos dados do usuário (JSON):\n${JSON.stringify(body.context ?? {})}`;
  let messages: Anthropic.Beta.BetaMessageParam[];
  let effort: 'low' | 'medium' = 'low';

  if (body.action === 'chat') {
    const history = (Array.isArray(body.messages) ? body.messages : []).slice(-10)
      .filter((m: any) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
      .map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 4000) }));
    if (!history.length || history[0].role !== 'user' || history.at(-1).role !== 'user') return fail('Envie uma pergunta.');
    // o resumo de dados vai junto da primeira pergunta da conversa
    history[0] = { role: 'user', content: `${context}\n\nPergunta: ${history[0].content}` };
    messages = history;
    if (body.mode === 'week') effort = 'medium';
  } else if (body.action === 'photos') {
    const imgs = (body.images || []).slice(0, 2);
    if (imgs.length !== 2) return fail('Envie duas fotos para comparar.');
    effort = 'medium';
    messages = [{
      role: 'user',
      content: [
        ...imgs.flatMap((im: any, i: number) => [
          { type: 'text' as const, text: `Foto ${i + 1} — ${im.date}${im.weight ? ` · ${im.weight} kg` : ''}` },
          { type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: String(im.data) } },
        ]),
        { type: 'text' as const, text: `${context}\n\nPose: ${body.pose || 'frente'}.\n${PHOTO_TASK}` },
      ],
    }];
  } else {
    return fail('Ação desconhecida');
  }

  try {
    const resp = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort },
      // se o modelo recusar por política, a própria API tenta de novo em um modelo alternativo
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages,
    });
    if (resp.stop_reason === 'refusal') return json({ text: 'Não consigo ajudar com esse pedido. Tente reformular a pergunta sobre o seu treino.', remaining: DAILY_LIMIT - quota.used });
    return json({ text: textOf(resp) || 'Sem resposta. Tente de novo.', remaining: DAILY_LIMIT - quota.used });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return fail('A chave da API do Claude é inválida. Confira o segredo ANTHROPIC_API_KEY.', 500);
    if (error instanceof Anthropic.RateLimitError) return fail('O coach está muito requisitado agora. Tente em um minuto.', 429);
    if (error instanceof Anthropic.BadRequestError) return fail(`Pedido recusado pela API: ${error.message}`, 400);
    if (error instanceof Anthropic.APIError) return fail(`Erro da API do Claude (${error.status}). Tente de novo.`, 502);
    return fail('Não consegui falar com o coach agora. Tente de novo.', 502);
  }
});
