-- Olimpo · configuração do servidor (Strava, lembretes e coach) — tudo de uma vez
-- Cole TUDO no SQL Editor do Supabase e clique em Run. Pode rodar mais de uma vez.

-- Olimpo · conexão com o Strava
-- Cole no SQL Editor do Supabase e clique em "Run". Pode rodar mais de uma vez.

-- Chaves de acesso ao Strava de cada usuário. Sem políticas de acesso: só a função "strava" (no servidor) lê e grava.
create table if not exists public.strava_tokens (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  athlete_id    bigint,
  athlete       jsonb,
  access_token  text   not null,
  refresh_token text   not null,
  expires_at    bigint not null,
  updated_at    timestamptz not null default now()
);
alter table public.strava_tokens enable row level security;

-- Código temporário que liga o retorno do Strava à conta que pediu a conexão
create table if not exists public.strava_oauth_state (
  nonce      text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.strava_oauth_state enable row level security;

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

-- Olimpo · Coach com IA: limite diário de perguntas por usuário (controle de custo)
-- Cole no SQL Editor do Supabase e clique em "Run". Pode rodar mais de uma vez.
create table if not exists public.coach_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  count   int  not null default 0,
  primary key (user_id, day)
);
alter table public.coach_usage enable row level security;
