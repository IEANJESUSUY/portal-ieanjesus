-- El formulario «Digitalización IEANJESÚS Uruguay», unido al Portal.
--
-- Se pega entero en Supabase → SQL Editor → Run, DESPUÉS de schema.sql. Se puede volver a pegar: no
-- borra nada. Si algún día se vuelve a pegar schema.sql, pegá también este atrás (schema.sql cierra
-- todos los permisos y los vuelve a abrir uno por uno).
--
-- Cómo funciona: la hoja de respuestas sigue privada en Google. El programa drive/FormularioAlPortal.gs
-- manda las respuestas acá con una llave que SOLO sirve para dejarlas; no puede leer nada del Portal.
-- Las lee únicamente la Administración Nacional, y nadie entra a Personas hasta que ella lo confirma.

create table if not exists public.form_sheet (
  id int primary key default 1 check (id = 1),
  token_hash text not null,                      -- la huella de la llave, nunca la llave
  rows jsonb not null default '[]'::jsonb,       -- la hoja: primero los títulos, después las respuestas
  updated_at timestamptz
);
alter table public.form_sheet enable row level security;  -- sin reglas: solo se usa con las dos funciones
revoke all on public.form_sheet from public, anon, authenticated;

create or replace function public.form_push(p_token text, p_rows jsonb) returns int
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from form_sheet where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')) then
    raise exception 'Llave del formulario no válida';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) < 1 then raise exception 'La hoja llegó vacía'; end if;
  if jsonb_array_length(p_rows) > 20000 or pg_column_size(p_rows) > 20000000 then raise exception 'La hoja es demasiado grande'; end if;
  update form_sheet set rows = p_rows, updated_at = now() where id = 1;  -- Supabase rechaza un update sin where
  return jsonb_array_length(p_rows) - 1;
end $$;

create or replace function public.form_rows() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_national_admin() then raise exception 'Solo la Administración Nacional puede ver las respuestas del formulario.'; end if;
  return (select jsonb_build_object('rows', rows, 'updated_at', updated_at) from form_sheet);
end $$;

revoke execute on function public.form_push(text, jsonb), public.form_rows() from public, anon, authenticated;
grant execute on function public.form_push(text, jsonb) to anon;
grant execute on function public.form_rows() to authenticated;

-- La llave se inventa sola la primera vez y se muestra UNA vez: copiala y pegala en el programa de Google.
-- ¿Se perdió? Ejecutá «delete from public.form_sheet where id = 1;» y volvé a pegar este archivo: sale una nueva
-- (las respuestas siguen en la hoja y se vuelven a mandar).
with nueva as materialized (select encode(extensions.gen_random_bytes(24), 'hex') as llave),
guardada as (
  insert into public.form_sheet (id, token_hash)
  select 1, encode(extensions.digest(llave, 'sha256'), 'hex') from nueva
  on conflict (id) do nothing returning id
)
select case when exists (select 1 from guardada) then llave else 'Ya estaba conectado: la llave anterior sigue sirviendo.' end as "LLAVE (copiala)"
from nueva;
