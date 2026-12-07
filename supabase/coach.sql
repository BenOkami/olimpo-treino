-- Olimpo · Coach com IA: limite diário de perguntas por usuário (controle de custo)
-- Cole no SQL Editor do Supabase e clique em "Run". Pode rodar mais de uma vez.
create table if not exists public.coach_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  count   int  not null default 0,
  primary key (user_id, day)
);
alter table public.coach_usage enable row level security;
