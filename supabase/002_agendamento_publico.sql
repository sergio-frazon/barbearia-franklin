-- =====================================================================
-- Agendamento público (sem login) — rode depois de schema.sql
-- O visitante NUNCA lê tabelas: só chama 3 funções que expõem o mínimo:
--   booking_info()      serviços ativos e horário de trabalho
--   booking_busy(dia)   intervalos ocupados do dia, sem nomes
--   book_appointment()  cria o agendamento validando tudo no servidor
-- Pode ser executado mais de uma vez.
-- =====================================================================

alter table public.settings
  add column if not exists public_booking boolean not null default true;

alter table public.appointments
  add column if not exists source text not null default 'painel';

do $$ begin
  alter table public.appointments
    add constraint appointments_source_chk check (source in ('painel', 'site'));
exception when duplicate_object then null; end $$;

-- Esquema privado (não exposto pela API) para funções auxiliares
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Dono da agenda que aceita agendamento online (sistema de um barbeiro só)
create or replace function private.booking_owner()
returns uuid
language sql
stable
set search_path = ''
as $$
  select s.owner_id from public.settings s where s.public_booking order by s.owner_id limit 1;
$$;

-- ---------------------------------------------------------------------
-- 1. Serviços e horário de trabalho
-- ---------------------------------------------------------------------
create or replace function public.booking_info()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid := private.booking_owner();
  v json;
begin
  if v_owner is null then
    return json_build_object('enabled', false);
  end if;

  select json_build_object(
    'enabled', true,
    'open_time', s.open_time,
    'close_time', s.close_time,
    'slot_minutes', s.slot_minutes,
    'work_days', s.work_days,
    'services', coalesce((
      select json_agg(json_build_object(
        'id', v.id, 'name', v.name, 'price', v.price, 'duration_min', v.duration_min
      ) order by v.sort_order, v.name)
      from public.services v
      where v.owner_id = v_owner and v.active
    ), '[]'::json)
  ) into v
  from public.settings s
  where s.owner_id = v_owner;

  return v;
end $$;

-- ---------------------------------------------------------------------
-- 2. Horários ocupados de um dia (apenas início e fim)
-- ---------------------------------------------------------------------
create or replace function public.booking_busy(p_day date)
returns table (starts_at timestamptz, ends_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  tz constant text := 'America/Sao_Paulo';
  v_owner uuid := private.booking_owner();
  v_today date := (now() at time zone tz)::date;
  v_from timestamptz;
begin
  if v_owner is null or p_day is null or p_day < v_today or p_day > v_today + 60 then
    return;
  end if;
  v_from := p_day::timestamp at time zone tz;
  return query
    select a.starts_at, a.ends_at
    from public.appointments a
    where a.owner_id = v_owner
      and a.status <> 'cancelado'
      and a.starts_at < v_from + interval '1 day'
      and a.ends_at > v_from
    order by a.starts_at;
end $$;

-- ---------------------------------------------------------------------
-- 3. Criar agendamento pelo site
-- Erros conhecidos (mensagem): BOOKING_CLOSED, INVALID_NAME, INVALID_PHONE,
-- INVALID_SERVICE, INVALID_TIME, TOO_MANY, SLOT_TAKEN, RATE_LIMIT
-- ---------------------------------------------------------------------
create or replace function public.book_appointment(
  p_name text,
  p_phone text,
  p_service_id uuid,
  p_starts_at timestamptz
)
returns json
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  tz constant text := 'America/Sao_Paulo';
  v_owner uuid := private.booking_owner();
  v_set public.settings;
  v_srv public.services;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_local timestamp;
  v_min int;
  v_open int;
  v_close int;
  v_end timestamptz;
  v_client uuid;
  v_id uuid;
  v_future int;
begin
  if v_owner is null then
    raise exception 'BOOKING_CLOSED';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'INVALID_NAME';
  end if;
  if v_phone !~ '^[0-9]{10,11}$' then
    raise exception 'INVALID_PHONE';
  end if;

  -- trava contra robôs: no máximo 30 agendamentos pelo site por hora, no total
  if (select count(*) from public.appointments a
      where a.owner_id = v_owner and a.source = 'site'
        and a.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'RATE_LIMIT';
  end if;

  select * into v_set from public.settings where owner_id = v_owner;
  select * into v_srv from public.services where id = p_service_id and owner_id = v_owner and active;
  if not found then
    raise exception 'INVALID_SERVICE';
  end if;

  -- precisa ser no futuro (10 min de antecedência) e em até 60 dias
  if p_starts_at is null or p_starts_at < now() + interval '10 minutes' or p_starts_at > now() + interval '60 days' then
    raise exception 'INVALID_TIME';
  end if;

  -- precisa cair num dia de trabalho, dentro do expediente e no intervalo da agenda
  v_local := p_starts_at at time zone tz;
  v_min := extract(hour from v_local)::int * 60 + extract(minute from v_local)::int;
  v_open := extract(hour from v_set.open_time)::int * 60 + extract(minute from v_set.open_time)::int;
  v_close := extract(hour from v_set.close_time)::int * 60 + extract(minute from v_set.close_time)::int;
  if not (extract(dow from v_local)::smallint = any (v_set.work_days))
     or extract(second from v_local) <> 0
     or v_min < v_open
     or v_min + v_srv.duration_min > v_close
     or (v_min - v_open) % v_set.slot_minutes <> 0 then
    raise exception 'INVALID_TIME';
  end if;

  -- no máximo 2 horários futuros por telefone (evita reservas em massa)
  select count(*) into v_future
  from public.appointments a
  join public.clients c on c.id = a.client_id
  where a.owner_id = v_owner and c.phone = v_phone and a.status = 'agendado' and a.starts_at > now();
  if v_future >= 2 then
    raise exception 'TOO_MANY';
  end if;

  -- reaproveita o cadastro pelo telefone; não altera o nome de quem já existe
  insert into public.clients (owner_id, full_name, phone)
  values (v_owner, v_name, v_phone)
  on conflict (owner_id, phone) do nothing;
  select id into v_client from public.clients where owner_id = v_owner and phone = v_phone;

  v_end := p_starts_at + make_interval(mins => v_srv.duration_min);
  begin
    insert into public.appointments
      (owner_id, client_id, service_id, service_name, price, starts_at, ends_at, status, source)
    values
      (v_owner, v_client, v_srv.id, v_srv.name, v_srv.price, p_starts_at, v_end, 'agendado', 'site')
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'SLOT_TAKEN';
  end;

  return json_build_object(
    'id', v_id,
    'starts_at', p_starts_at,
    'ends_at', v_end,
    'service_name', v_srv.name,
    'price', v_srv.price
  );
end $$;

-- ---------------------------------------------------------------------
-- Permissões: só essas três funções ficam abertas ao visitante
-- ---------------------------------------------------------------------
revoke all on function private.booking_owner() from public, anon, authenticated;
revoke all on function public.booking_info() from public;
revoke all on function public.booking_busy(date) from public;
revoke all on function public.book_appointment(text, text, uuid, timestamptz) from public;
grant execute on function public.booking_info() to anon, authenticated;
grant execute on function public.booking_busy(date) to anon, authenticated;
grant execute on function public.book_appointment(text, text, uuid, timestamptz) to anon, authenticated;

-- funções de gatilho não devem ser chamadas pela API
revoke all on function public.touch_updated_at() from public, anon, authenticated;
revoke all on function public.check_appointment_refs() from public, anon, authenticated;
