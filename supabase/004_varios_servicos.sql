-- =====================================================================
-- Vários serviços no mesmo horário (ex.: cabelo e barba + sobrancelha)
-- Rode depois de 003_seguranca.sql. Pode ser executado mais de uma vez.
--
-- O agendamento continua com service_name (nomes unidos por " + "),
-- price (soma) e service_id (primeiro serviço). A lista completa fica em
-- items: [{service_id, name, price, duration_min}], usada no relatório
-- por serviço do caixa.
-- =====================================================================

alter table public.appointments
  add column if not exists items jsonb not null default '[]'::jsonb;

do $$ begin
  alter table public.appointments
    add constraint appointments_items_chk check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 6);
exception when duplicate_object then null; end $$;

-- agendamentos antigos: um item com o serviço que já tinham
update public.appointments a
set items = jsonb_build_array(jsonb_build_object(
  'service_id', a.service_id,
  'name', a.service_name,
  'price', a.price,
  'duration_min', greatest(1, round(extract(epoch from (a.ends_at - a.starts_at)) / 60)::int)
))
where a.items = '[]'::jsonb;

-- a versão antiga (um serviço só) sai; o site passa a mandar a lista
drop function if exists public.book_appointment(text, text, uuid, timestamptz);

-- ---------------------------------------------------------------------
-- Criar agendamento pelo site com um ou mais serviços
-- Erros (mensagem): BOOKING_CLOSED, INVALID_NAME, INVALID_PHONE,
-- INVALID_SERVICE, INVALID_TIME, TOO_MANY, SLOT_TAKEN, RATE_LIMIT
-- ---------------------------------------------------------------------
create or replace function public.book_appointment(
  p_name text,
  p_phone text,
  p_service_ids uuid[],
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
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_n int := coalesce(cardinality(p_service_ids), 0);
  v_items jsonb;
  v_found int;
  v_label text;
  v_price numeric(10,2);
  v_duration int;
  v_first uuid;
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

  -- de 1 a 6 serviços, sem repetir, todos ativos e do Franklin
  if v_n < 1 or v_n > 6 or (select count(distinct x) from unnest(p_service_ids) x) <> v_n then
    raise exception 'INVALID_SERVICE';
  end if;

  select count(*),
         jsonb_agg(jsonb_build_object('service_id', s.id, 'name', s.name, 'price', s.price, 'duration_min', s.duration_min)
                   order by array_position(p_service_ids, s.id)),
         string_agg(s.name, ' + ' order by array_position(p_service_ids, s.id)),
         sum(s.price),
         sum(s.duration_min)
    into v_found, v_items, v_label, v_price, v_duration
  from public.services s
  where s.id = any (p_service_ids) and s.owner_id = v_owner and s.active;

  if v_found <> v_n then
    raise exception 'INVALID_SERVICE';
  end if;
  v_first := p_service_ids[1];

  select * into v_set from public.settings where owner_id = v_owner;

  -- precisa ser no futuro (10 min de antecedência) e em até 60 dias
  if p_starts_at is null or p_starts_at < now() + interval '10 minutes' or p_starts_at > now() + interval '60 days' then
    raise exception 'INVALID_TIME';
  end if;

  -- dia de trabalho, dentro do expediente (somando a duração de tudo) e na grade
  v_local := p_starts_at at time zone tz;
  v_min := extract(hour from v_local)::int * 60 + extract(minute from v_local)::int;
  v_open := extract(hour from v_set.open_time)::int * 60 + extract(minute from v_set.open_time)::int;
  v_close := extract(hour from v_set.close_time)::int * 60 + extract(minute from v_set.close_time)::int;
  if not (extract(dow from v_local)::smallint = any (v_set.work_days))
     or extract(second from v_local) <> 0
     or v_min < v_open
     or v_min + v_duration > v_close
     or (v_min - v_open) % v_set.slot_minutes <> 0 then
    raise exception 'INVALID_TIME';
  end if;

  -- no máximo 2 horários futuros por telefone (um combo conta como 1)
  select count(*) into v_future
  from public.appointments a
  join public.clients c on c.id = a.client_id
  where a.owner_id = v_owner and c.phone = v_phone and a.status = 'agendado' and a.starts_at > now();
  if v_future >= 2 then
    raise exception 'TOO_MANY';
  end if;

  insert into public.clients (owner_id, full_name, phone)
  values (v_owner, v_name, v_phone)
  on conflict (owner_id, phone) do nothing;
  select id into v_client from public.clients where owner_id = v_owner and phone = v_phone;

  v_end := p_starts_at + make_interval(mins => v_duration);
  begin
    insert into public.appointments
      (owner_id, client_id, service_id, service_name, price, items, starts_at, ends_at, status, source)
    values
      (v_owner, v_client, v_first, v_label, v_price, v_items, p_starts_at, v_end, 'agendado', 'site')
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'SLOT_TAKEN';
  end;

  return json_build_object(
    'id', v_id,
    'starts_at', p_starts_at,
    'ends_at', v_end,
    'service_name', v_label,
    'price', v_price
  );
end $$;

revoke all on function public.book_appointment(text, text, uuid[], timestamptz) from public;
grant execute on function public.book_appointment(text, text, uuid[], timestamptz) to anon, authenticated;
