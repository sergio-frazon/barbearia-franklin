-- =====================================================================
-- Barbearia Franklin — schema do banco (Supabase / Postgres)
-- Rode este arquivo inteiro no SQL Editor do painel do Supabase.
-- Pode ser executado mais de uma vez sem duplicar nada.
-- =====================================================================

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------
-- Status do agendamento
-- ---------------------------------------------------------------------
do $$ begin
  create type public.appointment_status as enum ('agendado', 'concluido', 'cancelado');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Serviços (tabela de preços editável)
-- ---------------------------------------------------------------------
create table if not exists public.services (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name          text not null check (char_length(trim(name)) between 2 and 80),
  price         numeric(10,2) not null check (price >= 0),
  duration_min  integer not null default 30 check (duration_min between 5 and 480),
  active        boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists services_owner_idx on public.services (owner_id);

-- ---------------------------------------------------------------------
-- Clientes
-- ---------------------------------------------------------------------
create table if not exists public.clients (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  full_name   text not null check (char_length(trim(full_name)) between 2 and 120),
  phone       text not null check (phone ~ '^[0-9]{10,13}$'),
  notes       text check (notes is null or char_length(notes) <= 1000),
  created_at  timestamptz not null default now()
);
create index if not exists clients_owner_idx on public.clients (owner_id);
create index if not exists clients_name_idx on public.clients (owner_id, lower(full_name));
create unique index if not exists clients_owner_phone_uq on public.clients (owner_id, phone);

-- ---------------------------------------------------------------------
-- Agendamentos
-- service_name e price guardam o valor do momento do agendamento,
-- para que mudanças futuras de preço não alterem o histórico.
-- ---------------------------------------------------------------------
create table if not exists public.appointments (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_id     uuid not null references public.clients(id) on delete restrict,
  service_id    uuid references public.services(id) on delete set null,
  service_name  text not null,
  price         numeric(10,2) not null check (price >= 0),
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  status        public.appointment_status not null default 'agendado',
  paid          boolean not null default false,
  notes         text check (notes is null or char_length(notes) <= 1000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint appointments_time_order check (ends_at > starts_at),
  -- só concluído pode estar pago
  constraint appointments_paid_only_done check (paid = false or status = 'concluido'),
  -- impede dois agendamentos ativos no mesmo horário
  constraint appointments_no_overlap exclude using gist (
    owner_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status <> 'cancelado')
);
create index if not exists appointments_owner_start_idx on public.appointments (owner_id, starts_at);
create index if not exists appointments_client_idx on public.appointments (client_id);
create index if not exists appointments_service_idx on public.appointments (service_id);

create or replace function public.touch_updated_at()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists appointments_touch on public.appointments;
create trigger appointments_touch before update on public.appointments
for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- Configurações (horário de funcionamento) — uma linha por usuário
-- work_days: 0 = domingo … 6 = sábado
-- ---------------------------------------------------------------------
create table if not exists public.settings (
  owner_id      uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  open_time     time not null default '09:00',
  close_time    time not null default '19:00',
  slot_minutes  integer not null default 30 check (slot_minutes in (15, 20, 30, 45, 60)),
  work_days     smallint[] not null default '{1,2,3,4,5,6}',
  constraint settings_hours check (close_time > open_time)
);

-- ---------------------------------------------------------------------
-- Segurança: RLS em todas as tabelas, cada linha pertence ao dono
-- ---------------------------------------------------------------------
alter table public.services     enable row level security;
alter table public.clients      enable row level security;
alter table public.appointments enable row level security;
alter table public.settings     enable row level security;

revoke all on public.services, public.clients, public.appointments, public.settings from anon;
grant select, insert, update, delete on public.services, public.clients, public.appointments, public.settings to authenticated;

do $$
declare t text;
begin
  foreach t in array array['services','clients','appointments','settings'] loop
    execute format('drop policy if exists "%1$s_select_own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_insert_own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_update_own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_delete_own" on public.%1$I', t);

    execute format('create policy "%1$s_select_own" on public.%1$I for select to authenticated using ((select auth.uid()) = owner_id)', t);
    execute format('create policy "%1$s_insert_own" on public.%1$I for insert to authenticated with check ((select auth.uid()) = owner_id)', t);
    execute format('create policy "%1$s_update_own" on public.%1$I for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id)', t);
    execute format('create policy "%1$s_delete_own" on public.%1$I for delete to authenticated using ((select auth.uid()) = owner_id)', t);
  end loop;
end $$;

-- O agendamento só pode apontar para cliente/serviço do mesmo dono
create or replace function public.check_appointment_refs()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.clients c where c.id = new.client_id and c.owner_id = new.owner_id) then
    raise exception 'Cliente não encontrado' using errcode = '23503';
  end if;
  if new.service_id is not null and not exists (
    select 1 from public.services s where s.id = new.service_id and s.owner_id = new.owner_id
  ) then
    raise exception 'Serviço não encontrado' using errcode = '23503';
  end if;
  return new;
end $$;

drop trigger if exists appointments_refs on public.appointments;
create trigger appointments_refs before insert or update on public.appointments
for each row execute function public.check_appointment_refs();
