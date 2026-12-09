-- =====================================================================
-- Serviço principal + adicionais — rode depois de 004_varios_servicos.sql
-- Principal (corte, cabelo e barba, barba...): no máximo 1 por horário.
-- Adicional (sobrancelha, depilação...): pode somar ao principal ou ir sozinho.
-- O Franklin muda o tipo de cada serviço em Ajustes.
-- Pode ser executado mais de uma vez.
-- =====================================================================

alter table public.services
  add column if not exists is_addon boolean not null default false;

-- os adicionais da tabela de preços inicial
update public.services
set is_addon = true
where not is_addon
  and (name ilike 'sobrancelha%' or name ilike 'depila%');

-- ---------------------------------------------------------------------
-- booking_info agora informa se o serviço é adicional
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
        'id', v.id, 'name', v.name, 'price', v.price, 'duration_min', v.duration_min, 'is_addon', v.is_addon
      ) order by v.is_addon, v.sort_order, v.name)
      from public.services v
      where v.owner_id = v_owner and v.active
    ), '[]'::json)
  ) into v
  from public.settings s
  where s.owner_id = v_owner;

  return v;
end $$;

-- ---------------------------------------------------------------------
-- book_appointment: igual à 004, com a trava de 1 serviço principal
-- Novo erro: ONE_MAIN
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

  -- no máximo um serviço principal; adicionais podem somar ou ir sozinhos
  if (select count(*) from public.services s
      where s.id = any (p_service_ids) and s.owner_id = v_owner and not s.is_addon) > 1 then
    raise exception 'ONE_MAIN';
  end if;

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

revoke all on function public.booking_info() from public;
grant execute on function public.booking_info() to anon, authenticated;
