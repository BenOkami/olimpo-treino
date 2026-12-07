-- Olimpo · lembretes (notificações no iPhone)
-- Cole no SQL Editor do Supabase e clique em "Run". Pode rodar mais de uma vez.
-- Antes, publique a função "push" (Edge Functions), senão o agendamento chama uma função que não existe.

-- Aparelhos que aceitaram receber lembretes, com as preferências de cada um
create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  prefs      jsonb not null default '{}'::jsonb,
  tz         text not null default 'America/Sao_Paulo',
  last_sent  jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;

-- Segredos gerados no próprio servidor (chaves de envio e senha do agendamento). Sem políticas: só as funções acessam.
create table if not exists public.app_secrets (
  key   text primary key,
  value text not null
);
alter table public.app_secrets enable row level security;
insert into public.app_secrets (key, value) values ('cron_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict (key) do nothing;

-- Agendamento: a cada 15 minutos o banco chama a função "push", que decide quem deve receber lembrete agora
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('olimpo-lembretes') where exists (select 1 from cron.job where jobname = 'olimpo-lembretes');
select cron.schedule(
  'olimpo-lembretes',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://fmsccmrjvbgbcakqiewh.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select value from public.app_secrets where key = 'cron_secret')),
    body := '{"action":"tick"}'::jsonb
  );
  $$
);
