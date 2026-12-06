-- =====================================================================
-- Endurecimento de segurança — rode depois de 002_agendamento_publico.sql
-- Pode ser executado mais de uma vez.
-- =====================================================================

-- 1. Extensões fora do esquema público (recomendação do Security Advisor)
create schema if not exists extensions;
do $$ begin
  if exists (select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace
             where e.extname = 'btree_gist' and n.nspname = 'public') then
    alter extension btree_gist set schema extensions;
  end if;
end $$;

-- 2. GraphQL não é usado pelo sistema: desligar reduz o que fica exposto
--    (a API GraphQL mostra a estrutura do banco para quem pergunta)
drop extension if exists pg_graphql;

-- 3. Visitante (anon) não lê nem altera nenhuma tabela, nem as futuras
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon, public;

-- 4. Funções novas não ficam executáveis por todos por padrão;
--    as três do agendamento público continuam liberadas explicitamente
grant execute on function public.booking_info() to anon, authenticated;
grant execute on function public.booking_busy(date) to anon, authenticated;
grant execute on function public.book_appointment(text, text, uuid, timestamptz) to anon, authenticated;

-- 5. Índices de apoio para as consultas do agendamento público e do limite
create index if not exists appointments_site_recent_idx
  on public.appointments (owner_id, created_at) where source = 'site';
create index if not exists appointments_client_idx
  on public.appointments (client_id);
create index if not exists appointments_service_idx
  on public.appointments (service_id);
