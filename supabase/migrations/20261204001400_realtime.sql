-- =============================================================================
-- 1400 · Realtime
--   Publica public.notifications para que la campana se actualice en vivo.
--   Supabase Realtime (postgres_changes) evalúa la política SELECT de RLS con
--   el JWT de cada suscriptor: nadie recibe notificaciones de otra organización
--   ni dirigidas a otro usuario.
--   El bloque es condicional: fuera de Supabase (p. ej. en los tests con
--   PGlite) la publicación no existe y no se hace nada.
-- =============================================================================
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
     ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;
