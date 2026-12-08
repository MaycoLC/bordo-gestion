-- =============================================================================
-- 2000 · Solicitudes de derechos (Ley 25.326): plazos no editables
--   * El vencimiento legal se calcula en la base y nadie lo puede cambiar.
--   * La fecha de recepción no puede ser futura ni modificarse después.
--   * Reabrir una solicitud resuelta borra su fecha de resolución.
-- =============================================================================

create or replace function private.dsr_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.received_at > now() + interval '5 minutes' then
      perform private.fail('invalid_date', 'La fecha de recepción no puede ser futura.');
    end if;
    new.due_at := case
      when new.request_type = 'access' then new.received_at + interval '10 days'
      else private.add_business_days(new.received_at, 5) end;
    new.resolved_at := null;
  else
    -- Datos que definen el plazo legal: inmutables una vez registrada la solicitud.
    new.received_at := old.received_at;
    new.due_at := old.due_at;
    new.request_type := old.request_type;
    new.organization_id := old.organization_id;
    new.created_by := old.created_by;
  end if;
  if new.status in ('completed', 'rejected') and new.resolved_at is null then
    new.resolved_at := now();
    new.handled_by := coalesce(new.handled_by, (select auth.uid()));
  elsif new.status in ('received', 'in_progress') then
    new.resolved_at := null;
  end if;
  return new;
end;
$$;

-- Permisos por columna: lo demás lo completa el trigger.
revoke insert, update on public.data_subject_requests from authenticated;
grant insert (organization_id, subject_type, subject_name, subject_email, subject_reference_id,
              request_type, status, details, received_at)
  on public.data_subject_requests to authenticated;
grant update (subject_name, subject_email, subject_reference_id, status, details, resolution_notes, handled_by)
  on public.data_subject_requests to authenticated;

-- El vencimiento lo fija siempre el trigger; el valor por defecto solo evita
-- que los clientes tengan que enviarlo (y no lo pueden enviar: sin permiso de columna).
alter table public.data_subject_requests alter column due_at set default now();
