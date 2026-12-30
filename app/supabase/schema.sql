-- Portal Nacional · IEANJESÚS Uruguay · Base central en Supabase
-- Se pega completo en Supabase → SQL Editor → Run. Se puede volver a ejecutar sin perder datos.
--
-- Cómo está guardado: cada ficha del Portal (persona, culto, movimiento, informe…) es una fila de
-- "records" con su contenido en "body". Las columnas church_id y committee_key dicen a qué
-- congregación y a qué comité pertenece, y las reglas de acceso (RLS) usan esas columnas para que:
--   · la Administración Nacional vea y cargue todo;
--   · cada pastor, secretaría o tesorería vea solo su congregación;
--   · cada comité nacional vea sus actividades y los pedidos que mandó a las iglesias;
--   · las cuentas del Portal Local (líder de comité, líder de célula, junta) NO puedan leer ni escribir
--     ninguna tabla: solo usan dos funciones (sección 6a) que les dan y les reciben únicamente lo suyo.

-- 1. Tablas -------------------------------------------------------------------------------------

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  space_type text not null check (space_type in ('national_admin', 'national_committee', 'church', 'preaching_place')),
  church_id text,          -- id de la congregación (fila de records con collection = 'churches')
  committee_key text,      -- jovenes, damas, musica, misiones, caballeros, escuela_dominical, comunicaciones…
  role text not null default 'Pastor',
  display_name text,
  created_at timestamptz not null default now()
);
create index if not exists memberships_user_idx on public.memberships (user_id);

create table if not exists public.records (
  id text primary key,
  collection text not null,
  church_id text,
  committee_key text,
  body jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists records_collection_idx on public.records (collection);
create index if not exists records_church_idx on public.records (church_id);
create index if not exists records_committee_idx on public.records (committee_key);

create table if not exists public.audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  action text not null,
  collection text,
  record_id text
);

-- Cuentas del Portal Local. Van en una tabla aparte de "memberships" a propósito: así ninguna regla
-- del Portal Nacional las tiene en cuenta y, si se roban un celular, por ahí no se llega a nada más.
create table if not exists public.local_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('comite', 'celula', 'junta', 'fotos')),
  church_id text,
  committee_key text,
  group_id text,
  role text not null default 'Líder',
  display_name text,
  created_by uuid,
  created_at timestamptz not null default now(),
  last_seen timestamptz,
  check (
    (kind = 'comite' and church_id is not null and committee_key is not null and group_id is null)
    or (kind = 'celula' and church_id is not null and group_id is not null and committee_key is null)
    or (kind = 'junta' and church_id is not null and committee_key = 'junta' and group_id is null)
    or (kind = 'fotos' and church_id is null and committee_key is null and group_id is null)
  )
);
create index if not exists local_accounts_user_idx on public.local_accounts (user_id);
create unique index if not exists local_accounts_unique_idx on public.local_accounts
  (user_id, kind, coalesce(church_id, ''), coalesce(committee_key, ''), coalesce(group_id, ''));

-- Lo que había antes de un cambio hecho desde el Portal Local, para poder recuperarlo.
alter table public.audit add column if not exists before jsonb;
create index if not exists audit_user_at_idx on public.audit (user_id, at);

-- 2. Permisos del usuario conectado ---------------------------------------------------------------
-- "security definer" para leer memberships sin pasar por sus propias reglas.

create or replace function public.is_national_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships where user_id = auth.uid() and space_type = 'national_admin')
$$;

create or replace function public.my_church_ids() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(church_id), '{}') from memberships where user_id = auth.uid() and church_id is not null
$$;

create or replace function public.my_committee_keys() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(committee_key), '{}') from memberships where user_id = auth.uid() and committee_key is not null
$$;

-- Tiene algún acceso asignado. Quien solo creó su usuario no ve nada hasta que se lo asignen.
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships where user_id = auth.uid())
$$;

-- Personas que integran un comité del usuario (para ver sus líderes en cada iglesia).
create or replace function public.my_committee_people() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(body->>'personId'), '{}') from records
  where collection = 'committeeMembers' and committee_key = any (my_committee_keys())
$$;

-- Rol del usuario en una congregación (si tiene varios, el de más permiso).
--   Pastor: todo · Secretaría: todo menos los diezmos · Tesorería: solo dinero e informes.
create or replace function public.role_kind(p_role text) returns text
language sql immutable set search_path = '' as $$
  select case when p_role ilike 'tesor%' then 'tesoreria' when p_role ilike 'secret%' then 'secretaria' else 'full' end
$$;

create or replace function public.church_role(p_church text) returns text
language sql stable security definer set search_path = public as $$
  select role from memberships where user_id = auth.uid() and church_id = p_church
  order by case role_kind(role) when 'full' then 0 when 'secretaria' then 1 else 2 end limit 1
$$;

create or replace function public.church_can_read(p_church text, p_collection text, p_body jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select case role_kind(church_role(p_church))
    when 'tesoreria' then p_collection in ('transactions', 'monthlyReports', 'churches', 'events', 'groups', 'serviceSchedules', 'activityAssignments', 'serviceBills')
    when 'secretaria' then not (p_collection = 'transactions' and p_body->>'category' = 'Diezmo')
    else true end
$$;

create or replace function public.church_can_write(p_church text, p_collection text, p_body jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select case role_kind(church_role(p_church))
    when 'tesoreria' then p_collection in ('transactions', 'serviceBills')
    when 'secretaria' then p_collection not in ('churches', 'nationalActivities') and not (p_collection = 'transactions' and p_body->>'category' = 'Diezmo')
    else p_collection <> 'nationalActivities' end
$$;

-- Lo que cargan los comités locales es de la congregación: el comité NACIONAL no lo ve (solo ve las
-- entregas que pidió, que son "activityAssignments").
create or replace function public.is_local_collection(p_collection text) returns boolean
language sql immutable set search_path = '' as $$
  select p_collection in ('localActivities', 'localMoney', 'committeeReports')
$$;

-- El pastor (o Nacional) administra las cuentas de Secretaría, Tesorería y Portal Local de su iglesia.
create or replace function public.can_manage_church(p_church text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_national_admin() or exists (
    select 1 from memberships where user_id = auth.uid() and church_id = p_church and role ilike 'pastor%'
  )
$$;

-- 3. Reglas de acceso (RLS) -----------------------------------------------------------------------

alter table public.memberships enable row level security;
alter table public.records enable row level security;
alter table public.audit enable row level security;

alter table public.local_accounts enable row level security;  -- sin reglas: solo la usan las funciones de abajo

-- "(select f())" en vez de "f()" hace que la base calcule el permiso una vez por consulta y no una por
-- fila: con muchos años de datos, el Portal sigue abriendo rápido.
drop policy if exists memberships_read on public.memberships;
create policy memberships_read on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or (select is_national_admin()));

drop policy if exists memberships_admin on public.memberships;
create policy memberships_admin on public.memberships for all to authenticated
  using ((select is_national_admin())) with check ((select is_national_admin()));

drop policy if exists records_read on public.records;
create policy records_read on public.records for select to authenticated using (
  (select is_national_admin())
  or (church_id = any ((select my_church_ids())::text[]) and church_can_read(church_id, collection, body))
  or (committee_key = any ((select my_committee_keys())::text[]) and not is_local_collection(collection))
  -- Lo nacional lo ven todos los que tienen acceso: congregaciones, actividades de comités y eventos nacionales.
  or (collection in ('churches', 'nationalActivities') and (select is_member()))
  or (church_id is null and collection in ('events', 'groups') and (select is_member()))
  or (collection = 'people' and id = any ((select my_committee_people())::text[]))
);

-- Un comité escribe lo suyo, pero no puede crear ni cambiar congregaciones.
drop policy if exists records_insert on public.records;
create policy records_insert on public.records for insert to authenticated with check (
  (select is_national_admin())
  or (church_id = any ((select my_church_ids())::text[]) and church_can_write(church_id, collection, body))
  or (committee_key = any ((select my_committee_keys())::text[]) and collection <> 'churches' and not is_local_collection(collection))
);

drop policy if exists records_update on public.records;
create policy records_update on public.records for update to authenticated
  using (
    (select is_national_admin())
    or (church_id = any ((select my_church_ids())::text[]) and church_can_write(church_id, collection, body))
    or (committee_key = any ((select my_committee_keys())::text[]) and collection <> 'churches' and not is_local_collection(collection))
  )
  with check (
    (select is_national_admin())
    or (church_id = any ((select my_church_ids())::text[]) and church_can_write(church_id, collection, body))
    or (committee_key = any ((select my_committee_keys())::text[]) and collection <> 'churches' and not is_local_collection(collection))
  );

drop policy if exists records_delete on public.records;
create policy records_delete on public.records for delete to authenticated using ((select is_national_admin()));

drop policy if exists audit_read on public.audit;
create policy audit_read on public.audit for select to authenticated using (is_national_admin());

-- 4. Historial de cambios (quién creó o cambió cada ficha) ----------------------------------------

create or replace function public.log_record_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit (user_id, action, collection, record_id)
  values (auth.uid(), lower(tg_op), coalesce(new.collection, old.collection), coalesce(new.id, old.id));
  return coalesce(new, old);
end $$;

drop trigger if exists records_audit on public.records;
create trigger records_audit after insert or update or delete on public.records
  for each row execute function public.log_record_change();

-- La congregación y el comité escritos adentro de la ficha tienen que ser los mismos que usan las
-- reglas de acceso: nadie puede guardar en su iglesia una ficha que diga ser de otra.
-- También anota quién cargó cada cosa (lo pone la base, no la pantalla: no se puede falsear).
create or replace function public.guard_record() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if new.collection = 'churches' then
    if new.church_id is distinct from new.id then raise exception 'La congregación no coincide.'; end if;
  elsif coalesce(new.body->>'churchId', '') <> coalesce(new.church_id, '') then
    raise exception 'La congregación de la ficha no coincide.';
  end if;
  if coalesce(new.body->>'committeeKey', '') <> '' and (new.body->>'committeeKey') is distinct from new.committee_key then
    raise exception 'El comité de la ficha no coincide.';
  end if;
  if tg_op = 'UPDATE' and new.collection <> old.collection then raise exception 'No se puede cambiar el tipo de ficha.'; end if;
  if auth.uid() is not null and new.collection in ('localActivities', 'localMoney', 'committeeReports', 'cellReports', 'activityAssignments', 'attendance')
    and not exists (select 1 from local_accounts where user_id = auth.uid() and kind = 'fotos') then
    select display_name into v_name from (
      select display_name, 0 as o from local_accounts where user_id = auth.uid()
      union all select display_name, 1 from memberships where user_id = auth.uid()
    ) n where display_name is not null order by o limit 1;
    if tg_op = 'INSERT' or coalesce(old.body->>'loadedBy', '') = '' then
      new.body := new.body || jsonb_build_object('loadedBy', coalesce(v_name, 'Cuenta sin nombre'));
    else
      new.body := new.body || jsonb_build_object('loadedBy', old.body->>'loadedBy', 'editedBy', coalesce(v_name, 'Cuenta sin nombre'));
    end if;
  end if;
  -- Las fotos de células que ya están en el Drive no se pierden si alguien corrige el informe.
  if tg_op = 'UPDATE' and new.collection = 'cellReports' and old.body ? 'drivePhotos' and not (new.body ? 'drivePhotos') then
    new.body := new.body || jsonb_build_object('drivePhotos', old.body->'drivePhotos');
  end if;
  return new;
end $$;

drop trigger if exists records_guard on public.records;
create trigger records_guard before insert or update on public.records
  for each row execute function public.guard_record();

-- 5. Fotos (almacenamiento de archivos) -----------------------------------------------------------
-- Las fotos no van adentro de la base: se guardan como archivos en el bucket "fotos", en carpetas
-- <congregación>/<comité>/<archivo>.webp, y en la base queda solo la referencia. Así la base es
-- liviana y cada foto se descarga recién cuando alguien la mira. El bucket es privado: se ve con
-- enlaces temporales y solo quien tiene permiso sobre esa congregación o ese comité.
-- El Portal Local usa carpetas propias: <congregación>/local-<comité>/ y <congregación>/celula-<grupo>/.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = 2097152,
  allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png'];

-- Carpetas de fotos que puede ver y usar una cuenta del Portal Local (nunca las de otro comité o célula).
create or replace function public.local_photo_folder(p_name text, p_write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from local_accounts a
    where a.user_id = auth.uid() and case a.kind
      when 'comite' then split_part(p_name, '/', 1) = a.church_id
        and split_part(p_name, '/', 2) in ('local-' || a.committee_key, a.committee_key)
      when 'celula' then split_part(p_name, '/', 1) = a.church_id
        and split_part(p_name, '/', 2) = 'celula-' || regexp_replace(a.group_id, '[^A-Za-z0-9_-]', '_', 'g')
      when 'junta' then split_part(p_name, '/', 1) = a.church_id
        and (split_part(p_name, '/', 2) = 'local-junta' or (not p_write and split_part(p_name, '/', 2) like 'local-%'))
      -- La cuenta que pasa las fotos al Drive de la iglesia: solo ve las de células, y no sube ninguna.
      when 'fotos' then not p_write and split_part(p_name, '/', 2) like 'celula-%'
    end
  )
$$;

-- Tope por persona: 80 fotos por día alcanzan de sobra y evitan que una cuenta robada llene el espacio.
create or replace function public.photos_left_today() returns boolean
language sql stable security definer set search_path = public, storage as $$
  select count(*) < 80 from storage.objects where bucket_id = 'fotos' and owner_id = auth.uid()::text and created_at > now() - interval '1 day'
$$;

create or replace function public.is_photo_mover() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from local_accounts where user_id = auth.uid() and kind = 'fotos')
$$;

drop policy if exists fotos_read on storage.objects;
create policy fotos_read on storage.objects for select to authenticated using (
  bucket_id = 'fotos' and (
    (select is_national_admin())
    or (storage.foldername(name))[1] = any ((select my_church_ids())::text[])
    or (storage.foldername(name))[2] = any ((select my_committee_keys())::text[])
    or local_photo_folder(name, false)
  )
);

drop policy if exists fotos_insert on storage.objects;
create policy fotos_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'fotos' and (
    (select is_national_admin())
    or (storage.foldername(name))[1] = any ((select my_church_ids())::text[])
    or (storage.foldername(name))[2] = any ((select my_committee_keys())::text[])
    or (local_photo_folder(name, true) and (select photos_left_today()))
  )
);

drop policy if exists fotos_delete on storage.objects;
create policy fotos_delete on storage.objects for delete to authenticated using (
  bucket_id = 'fotos' and ((select is_national_admin()) or ((select is_photo_mover()) and (storage.foldername(name))[2] like 'celula-%'))
);

-- 6. Cuentas y permisos desde el Portal (Configuración → Usuarios y permisos) --------------------
-- Pastores y Nacional entran con su correo (cada uno crea su usuario con "Es mi primera vez").
-- Secretaría, Tesorería y comités tienen cuentas con usuario (secretaria.maldonado), que no dependen de
-- una persona: las crea Nacional (o el pastor, las de su iglesia) y les pone o cambia la contraseña.
-- Por dentro, esas cuentas son usuario@cuentas.ieanjesus.uy, una dirección que no recibe correos.

create or replace function public.assign_membership(
  p_email text, p_space_type text, p_church_id text, p_committee_key text, p_role text, p_display_name text
) returns void
language plpgsql security definer set search_path = public, auth as $$
declare v_user uuid;
begin
  if not (
    is_national_admin()
    or (p_space_type in ('church', 'preaching_place') and role_kind(p_role) in ('secretaria', 'tesoreria') and can_manage_church(p_church_id))
  ) then
    raise exception 'No tenés permiso para dar ese acceso.';
  end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then raise exception 'Ese correo o usuario todavía no existe en el Portal.'; end if;
  -- Un pastor no puede tomar una cuenta que ya usa otra iglesia o un comité nacional.
  if not is_national_admin() and not owns_account(v_user) then raise exception 'Ese usuario ya lo usa otra iglesia. Elegí otro nombre de usuario.'; end if;
  insert into memberships (user_id, space_type, church_id, committee_key, role, display_name)
  values (v_user, p_space_type, nullif(p_church_id, ''), nullif(p_committee_key, ''), coalesce(nullif(p_role, ''), 'Pastor'), nullif(p_display_name, ''));
end $$;

create or replace function public.list_memberships()
returns table (id uuid, email text, space_type text, church_id text, committee_key text, role text, display_name text)
language sql stable security definer set search_path = public, auth as $$
  select m.id, u.email::text, m.space_type, m.church_id, m.committee_key, m.role, m.display_name
  from memberships m join auth.users u on u.id = m.user_id
  where is_national_admin() or (m.church_id is not null and can_manage_church(m.church_id))
  order by m.church_id, u.email
$$;

create or replace function public.remove_membership(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_member memberships;
begin
  select * into v_member from memberships where id = p_id;
  if v_member.id is null then return; end if;
  if not (is_national_admin() or (role_kind(v_member.role) in ('secretaria', 'tesoreria') and can_manage_church(v_member.church_id))) then
    raise exception 'No tenés permiso para quitar ese acceso.';
  end if;
  delete from memberships where id = p_id;
end $$;

create or replace function public.set_account_password(p_email text, p_password text) returns void
language plpgsql security definer set search_path = public, auth, extensions as $$
declare v_user uuid;
begin
  if length(coalesce(p_password, '')) < 8 then raise exception 'La contraseña tiene que tener al menos 8 letras o números.'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then raise exception 'No existe esa cuenta.'; end if;
  -- Nacional cambia cualquiera; el pastor, solo cuentas con usuario que sean ENTERAMENTE de su iglesia.
  -- (Si esa cuenta también entra a otra iglesia o a un comité nacional, solo la cambia Nacional.)
  if not (is_national_admin() or (lower(trim(p_email)) like '%@cuentas.ieanjesus.uy' and owns_account(v_user))) then
    raise exception 'No podés cambiar la contraseña de esa cuenta.';
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = v_user;
  -- Cierra la sesión en todos los celulares donde estaba abierta esa cuenta, y ya no les llegan avisos.
  delete from public.push_subscriptions where user_id = v_user;
  begin
    delete from auth.sessions where user_id = v_user;
  exception when others then null;
  end;
end $$;

-- Todos los accesos de esa cuenta son de iglesias que administra quien pregunta. Una cuenta sin ningún
-- acceso (por ejemplo, la de una secretaría anterior) la puede volver a usar cualquier pastor.
create or replace function public.owns_account(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships where user_id = auth.uid() and role ilike 'pastor%' and church_id is not null)
    and not exists (
      select 1 from memberships m where m.user_id = p_user
        and not (m.church_id is not null and role_kind(m.role) in ('secretaria', 'tesoreria') and can_manage_church(m.church_id))
    )
    and not exists (
      select 1 from local_accounts a where a.user_id = p_user and not (a.church_id is not null and can_manage_church(a.church_id))
    )
$$;

-- 6a. Portal Local -------------------------------------------------------------------------------
-- La puerta de los líderes. Con una cuenta local no se puede leer ni escribir ninguna tabla: todo pasa
-- por local_state (trae lo suyo) y local_save (guarda lo suyo). La congregación, el comité y la célula
-- salen de la cuenta, nunca de lo que mande la pantalla.

create or replace function public.local_spaces()
returns table (id uuid, kind text, church_id text, church_name text, city text, pastor text, committee_key text, group_id text, group_name text, role text, display_name text)
language sql stable security definer set search_path = public as $$
  select a.id, a.kind, a.church_id, c.body->>'name', c.body->>'city', c.body->>'pastor', a.committee_key, a.group_id, g.body->>'name', a.role, a.display_name
  from local_accounts a
  left join records c on c.id = a.church_id and c.collection = 'churches'
  left join records g on g.id = a.group_id and g.collection = 'groups'
  where a.user_id = auth.uid() and a.kind <> 'fotos'
  order by a.created_at
$$;

create or replace function public.local_account(p_account uuid) returns local_accounts
language plpgsql stable security definer set search_path = public as $$
declare v local_accounts;
begin
  select * into v from local_accounts where id = p_account and user_id = auth.uid() and kind <> 'fotos';
  if v.id is null then raise exception 'Tu acceso a este espacio fue retirado. Hablá con tu pastor.'; end if;
  return v;
end $$;

-- Deja solo los datos nombrados de una ficha.
create or replace function public.pick(p_body jsonb, p_keys text[]) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(p_body) where key = any (p_keys)
$$;

-- Lo que ve cada cuenta (los últimos 14 meses; lo anterior lo consulta el pastor):
--   comité: sus actividades, su dinero, sus informes y las entregas que le pidieron.
--   célula: los informes de su célula.
--   junta: cultos y listas, nombres de las personas (sin teléfono, dirección ni nacimiento), actividades
--          de los comités de su iglesia, y sus propios informes y dinero. No ve diezmos ni ofrendas.
create or replace function public.local_state(p_account uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a local_accounts := local_account(p_account);
  v_since text := to_char(current_date - 430, 'YYYY-MM-DD');
  v_rows jsonb;
begin
  update local_accounts set last_seen = now() where id = a.id;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'collection', x.collection, 'body', x.body)), '[]'::jsonb) into v_rows
  from (
    -- Lo propio del comité o de la junta
    select r.id, r.collection, r.body from records r
    where a.kind in ('comite', 'junta') and r.church_id = a.church_id and r.committee_key = a.committee_key
      and r.collection in ('localActivities', 'localMoney', 'committeeReports')
      and coalesce(r.body->>'date', r.body->>'from', '9999') >= v_since
    union all
    -- Entregas pedidas por el comité nacional
    select r.id, r.collection, r.body from records r
    where a.kind = 'comite' and r.church_id = a.church_id and r.committee_key = a.committee_key and r.collection = 'activityAssignments'
    union all
    select r.id, r.collection, pick(r.body, array['id', 'name', 'kind', 'motto', 'description', 'instructions', 'committeeKey', 'modality', 'dateMode', 'date', 'deadline', 'status', 'requiresAttendance', 'requiresOffering'])
    from records r
    where r.collection = 'nationalActivities' and a.kind in ('comite', 'junta')
      and exists (select 1 from records s where s.collection = 'activityAssignments' and s.church_id = a.church_id and s.body->>'activityId' = r.id
                  and (a.kind = 'junta' or s.committee_key = a.committee_key))
    union all
    -- Célula
    select r.id, r.collection, r.body from records r
    where a.kind = 'celula' and r.collection = 'cellReports' and r.church_id = a.church_id and r.body->>'groupId' = a.group_id
      and coalesce(r.body->>'weekStart', '9999') >= v_since
    union all
    -- Junta: actividades de los comités de su iglesia
    select r.id, r.collection, r.body from records r
    where a.kind = 'junta' and r.collection = 'localActivities' and r.church_id = a.church_id and r.committee_key <> 'junta'
      and coalesce(r.body->>'date', '9999') >= v_since
    union all
    select r.id, r.collection, pick(r.body, array['id', 'name', 'churchId', 'activityId', 'status', 'localDate', 'eventId'])
    from records r
    where a.kind = 'junta' and r.collection = 'activityAssignments' and r.church_id = a.church_id
    union all
    select r.id, r.collection, pick(r.body, array['id', 'name', 'churchId', 'preachingPlaceId', 'date', 'time', 'kind', 'scheduleId', 'activityId', 'committeeKey', 'status'])
    from records r
    where a.kind = 'junta' and r.collection = 'events' and r.church_id = a.church_id and coalesce(r.body->>'date', '') >= v_since
    union all
    select r.id, r.collection, pick(r.body, array['id', 'name', 'churchId', 'preachingPlaceId', 'day', 'time', 'location', 'status'])
    from records r
    where a.kind = 'junta' and r.collection = 'serviceSchedules' and r.church_id = a.church_id
    union all
    select r.id, r.collection, pick(r.body, array['id', 'eventId', 'churchId', 'people', 'visitors', 'activityId', 'assignmentId'])
    from records r join records e on e.id = r.body->>'eventId' and e.collection = 'events'
    where a.kind = 'junta' and r.collection = 'attendance' and r.church_id = a.church_id and coalesce(e.body->>'date', '') >= v_since
    union all
    -- De cada persona, solo lo necesario para pasar lista y sacar los promedios.
    select r.id, r.collection, pick(r.body, array['id', 'name', 'surname', 'gender', 'churchId', 'preachingPlaceId', 'status', 'ageGroup'])
      || jsonb_build_object('ageGroup', case
           when r.body->>'birthday' ~ '^\d{4}-\d{2}-\d{2}$' then case
             when (r.body->>'birthday') > to_char(current_date - interval '12 years', 'YYYY-MM-DD') then 'Niño'
             when (r.body->>'birthday') > to_char(current_date - interval '26 years', 'YYYY-MM-DD') then 'Joven'
             else 'Adulto' end
           else coalesce(nullif(r.body->>'ageGroup', ''), 'Adulto') end)
    from records r
    where a.kind = 'junta' and r.collection = 'people' and r.church_id = a.church_id and coalesce(r.body->>'status', '') <> 'Inactivo'
  ) x;
  return v_rows;
end $$;

create or replace function public.local_save(p_account uuid, p_collection text, p_id text, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a local_accounts := local_account(p_account);
  v_old records;
  v_new jsonb;
  v_key text := a.committee_key;
  v_id text := p_id;
  v_event records;
  v_activity records;
  v_photo text;
  v_folder text;
  v_now text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if not (case a.kind
    when 'comite' then p_collection in ('localActivities', 'localMoney', 'committeeReports', 'activityAssignments')
    when 'celula' then p_collection = 'cellReports'
    when 'junta' then p_collection in ('localActivities', 'localMoney', 'committeeReports', 'events', 'attendance', 'people')
    else false end)
  then raise exception 'Tu cuenta no puede guardar este dato.'; end if;
  if v_id is null or v_id !~ '^[A-Za-z0-9_-]{6,80}$' then raise exception 'Ficha no válida.'; end if;
  if p_body is null or jsonb_typeof(p_body) <> 'object' or length(p_body::text) > 60000 then raise exception 'El texto es demasiado largo.'; end if;
  if p_body::text ~ 'data:image' then raise exception 'La foto no se subió bien. Probá de nuevo.'; end if;
  if (select count(*) from audit where user_id = auth.uid() and at > now() - interval '1 day') > 400 then
    raise exception 'Hiciste demasiados cambios en un día. Probá mañana o hablá con tu pastor.';
  end if;
  if coalesce(p_body->>'date', p_body->>'weekStart', p_body->>'localDate', '') !~ '^(\d{4}-\d{2}-\d{2})?$' then raise exception 'La fecha no es válida.'; end if;

  -- La lista de un culto es una sola: si ya existe, se corrige esa.
  if p_collection = 'attendance' then
    select r.id into v_id from records r where r.collection = 'attendance' and r.body->>'eventId' = p_body->>'eventId' and r.church_id = a.church_id limit 1;
    v_id := coalesce(v_id, p_id);
  end if;

  perform pg_advisory_xact_lock(hashtext(v_id));
  select * into v_old from records where id = v_id;
  if v_old.id is not null and (
    v_old.collection <> p_collection
    or v_old.church_id is distinct from a.church_id
    or (a.kind = 'comite' and v_old.committee_key is distinct from a.committee_key)
    or (a.kind = 'junta' and p_collection in ('localActivities', 'localMoney', 'committeeReports') and v_old.committee_key is distinct from 'junta')
    or (a.kind = 'celula' and v_old.body->>'groupId' is distinct from a.group_id)
  ) then raise exception 'Ese dato no es de tu espacio.'; end if;

  -- Las fotos que se nombran tienen que estar en las carpetas de esta cuenta.
  for v_photo in select m[1] from regexp_matches(p_body::text, 'storage:([^"\\]+)', 'g') m loop
    if not local_photo_folder(v_photo, false) then raise exception 'Esa foto no es de tu espacio.'; end if;
  end loop;

  if p_collection = 'localActivities' then
    v_new := pick(p_body, array['name', 'kind', 'date', 'description', 'results', 'families', 'place', 'attendance', 'photos', 'inReport', 'removed', 'notes']);
  elsif p_collection = 'localMoney' then
    v_new := pick(p_body, array['name', 'kind', 'date', 'direction', 'amount', 'photo', 'removed', 'notes']);
    if coalesce(v_new->>'amount', '') !~ '^\d{1,10}(\.\d{1,2})?$' then raise exception 'El monto no es válido.'; end if;
  elsif p_collection = 'committeeReports' then
    if v_old.body->>'status' = 'Revisado' then raise exception 'El pastor ya revisó este informe. Si hay que cambiar algo, hablá con tu pastor.'; end if;
    v_new := pick(p_body, array['name', 'reportType', 'month', 'from', 'to', 'status', 'place', 'pastor', 'members', 'checks', 'metrics', 'facts', 'included', 'notes', 'submittedAt', 'cover'])
      || jsonb_build_object('status', case when p_body->>'status' = 'Enviado' then 'Enviado' else 'Borrador' end);
  elsif p_collection = 'activityAssignments' then
    if v_old.id is null then raise exception 'Esa entrega no existe.'; end if;
    if v_old.body->>'status' = 'Aprobada' then raise exception 'El comité nacional ya recibió esta entrega.'; end if;
    v_new := v_old.body || pick(p_body, array['localDate', 'attendanceCount', 'visitorsCount', 'description', 'photos'])
      || jsonb_build_object('status', case when v_old.body->>'status' in ('Observada', 'Corregida') then 'Corregida' else 'Enviada' end, 'submittedAt', v_now);
    if jsonb_typeof(p_body->'financialData') = 'object' then
      v_new := v_new || jsonb_build_object('financialData',
        case when jsonb_typeof(v_old.body->'financialData') = 'object' then v_old.body->'financialData' else '{}'::jsonb end
        || pick(p_body->'financialData', array['reportedOfferingTotal', 'totalGathered']) || '{"status":"Enviado"}'::jsonb);
    end if;
    v_key := v_old.committee_key;
  elsif p_collection = 'cellReports' then
    v_new := pick(p_body, array['weekStart', 'weekEnd', 'meetingDate', 'adults', 'visitors', 'children', 'offering', 'leader', 'notes', 'photos', 'removed'])
      || jsonb_build_object('groupId', a.group_id, 'source', 'Portal Local',
           'name', coalesce((select body->>'name' from records where id = a.group_id and collection = 'groups'), 'Célula'));
    if exists (select 1 from jsonb_each_text(pick(v_new, array['adults', 'visitors', 'children', 'offering'])) where value !~ '^\d{1,9}(\.\d{1,2})?$') then
      raise exception 'Revisá los números.';
    end if;
    -- Las fotos que ya pasaron al Drive no se pierden al corregir el informe.
    if v_old.body ? 'drivePhotos' then v_new := v_new || jsonb_build_object('drivePhotos', v_old.body->'drivePhotos'); end if;
    v_key := null;
  elsif p_collection = 'people' then
    if v_old.id is not null then raise exception 'Los datos de una persona los cambia el pastor o la secretaría.'; end if;
    v_new := pick(p_body, array['name', 'surname', 'gender', 'ageGroup']) || jsonb_build_object('status', 'Amigo', 'notes', 'Anotada al pasar lista en el Portal Local.');
    if coalesce(trim(v_new->>'name'), '') = '' then raise exception 'Falta el nombre.'; end if;
    v_key := null;
  elsif p_collection = 'events' then
    if v_old.id is not null then return v_old.body; end if;
    v_new := pick(p_body, array['name', 'date', 'time', 'scheduleId', 'activityId'])
      || jsonb_build_object('kind', 'Culto', 'modality', 'Presencial', 'scopeAudience', 'Congregación local', 'publicVisible', 'Sí', 'featured', 'No', 'showInChurchCalendar', 'Sí');
    if coalesce(v_new->>'date', '') = '' then raise exception 'Falta la fecha del culto.'; end if;
    v_key := null;
    if coalesce(p_body->>'activityId', '') <> '' then
      -- Un culto pedido por un comité nacional (por ejemplo, el misionero): la lista le llega también a ese comité.
      select n.* into v_activity from records n where n.collection = 'nationalActivities' and n.id = p_body->>'activityId'
        and exists (select 1 from records s where s.collection = 'activityAssignments' and s.church_id = a.church_id and s.body->>'activityId' = n.id);
      if v_activity.id is null then raise exception 'Esa actividad no es de tu iglesia.'; end if;
      v_key := v_activity.committee_key;
      v_new := v_new || jsonb_build_object('committeeKey', v_key);
      if v_activity.body->>'kind' = 'Culto misionero' then v_new := v_new || '{"kind":"Culto misionero"}'::jsonb; end if;
    end if;
  elsif p_collection = 'attendance' then
    select * into v_event from records where collection = 'events' and id = p_body->>'eventId' and church_id = a.church_id;
    if v_event.id is null then raise exception 'Ese culto no es de tu iglesia.'; end if;
    v_new := coalesce(v_old.body, '{}'::jsonb) || jsonb_build_object(
      'eventId', v_event.id,
      'activityId', coalesce(v_event.body->>'activityId', ''),
      'visitors', least(greatest(coalesce((p_body->>'visitors')::numeric, 0), 0), 10000)::int,
      'people', coalesce((select jsonb_agg(p.id) from records p where p.collection = 'people' and p.church_id = a.church_id
        and p.id in (select jsonb_array_elements_text(case when jsonb_typeof(p_body->'people') = 'array' then p_body->'people' else '[]'::jsonb end))), '[]'::jsonb));
    v_key := v_event.committee_key;
  end if;

  v_new := v_new || jsonb_build_object('id', v_id, 'churchId', a.church_id, 'updatedAt', v_now,
    'createdAt', coalesce(v_old.body->>'createdAt', v_now));
  if p_collection in ('localActivities', 'localMoney', 'committeeReports') then v_new := v_new || jsonb_build_object('committeeKey', a.committee_key); end if;

  if v_old.id is not null then
    insert into audit (user_id, action, collection, record_id, before) values (auth.uid(), 'local_before', p_collection, v_id, v_old.body);
  end if;
  insert into records (id, collection, church_id, committee_key, body, updated_at)
  values (v_id, p_collection, a.church_id, v_key, v_new, now())
  on conflict (id) do update set body = excluded.body, committee_key = excluded.committee_key, updated_at = now()
  returning body into v_new;
  return v_new;
end $$;

-- Cuentas del Portal Local: las crea, lista y quita el pastor de esa iglesia (o Nacional).
create or replace function public.assign_local_account(
  p_email text, p_kind text, p_church_id text, p_committee_key text, p_group_id text, p_role text, p_display_name text
) returns void
language plpgsql security definer set search_path = public, auth as $$
declare v_user uuid;
begin
  if p_kind = 'fotos' then
    if not is_national_admin() then raise exception 'No tenés permiso para dar ese acceso.'; end if;
  elsif p_kind not in ('comite', 'celula', 'junta') or not can_manage_church(p_church_id) then
    raise exception 'No tenés permiso para dar ese acceso.';
  end if;
  if lower(trim(p_email)) not like '%@cuentas.ieanjesus.uy' then raise exception 'El Portal Local usa cuentas con usuario, no con correo.'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then raise exception 'Ese usuario todavía no existe en el Portal.'; end if;
  -- Un pastor no puede tomar una cuenta que ya usa otra iglesia o un comité nacional.
  if not is_national_admin() and not owns_account(v_user) then raise exception 'Ese usuario ya lo usa otra iglesia. Elegí otro nombre de usuario.'; end if;
  if p_kind = 'comite' and p_committee_key not in ('escuela_dominical', 'jovenes', 'damas', 'caballeros', 'obra_social', 'misiones', 'comunicaciones', 'musica') then
    raise exception 'Ese comité no existe.';
  end if;
  if p_kind = 'celula' and not exists (select 1 from records where id = p_group_id and collection = 'groups' and church_id = p_church_id) then
    raise exception 'Esa célula no es de esa iglesia.';
  end if;
  insert into local_accounts (user_id, kind, church_id, committee_key, group_id, role, display_name, created_by)
  values (v_user, p_kind, case when p_kind <> 'fotos' then p_church_id end,
    case p_kind when 'comite' then p_committee_key when 'junta' then 'junta' end,
    case when p_kind = 'celula' then p_group_id end,
    coalesce(nullif(trim(p_role), ''), 'Líder'), nullif(trim(p_display_name), ''), auth.uid())
  on conflict do nothing;
end $$;

create or replace function public.list_local_accounts()
returns table (id uuid, email text, kind text, church_id text, committee_key text, group_id text, role text, display_name text, last_seen timestamptz)
language sql stable security definer set search_path = public, auth as $$
  select a.id, u.email::text, a.kind, a.church_id, a.committee_key, a.group_id, a.role, a.display_name, a.last_seen
  from local_accounts a join auth.users u on u.id = a.user_id
  where is_national_admin() or (a.church_id is not null and can_manage_church(a.church_id))
  order by a.church_id, a.kind, u.email
$$;

create or replace function public.remove_local_account(p_id uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
declare v local_accounts;
begin
  select * into v from local_accounts where id = p_id;
  if v.id is null then return; end if;
  if not (is_national_admin() or (v.church_id is not null and can_manage_church(v.church_id))) then raise exception 'No tenés permiso para quitar ese acceso.'; end if;
  delete from local_accounts where id = p_id;
  begin
    delete from auth.sessions where user_id = v.user_id;
  exception when others then null;
  end;
end $$;

-- Fotos de células → Google Drive. El programa de Drive entra con una cuenta "fotos" que solo ve las
-- fotos de células: las copia a la carpeta de la iglesia, avisa acá y recién entonces borra la del Portal.
create or replace function public.cell_photos_pending()
returns table (record_id text, church text, cell text, meeting date, photo text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_photo_mover() then raise exception 'No tenés permiso.'; end if;
  return query
    select r.id, coalesce(c.body->>'name', 'Congregación'), coalesce(r.body->>'name', 'Célula'),
      coalesce(nullif(r.body->>'meetingDate', ''), r.body->>'weekStart')::date, p.value
    from records r
    left join records c on c.id = r.church_id and c.collection = 'churches'
    cross join lateral jsonb_array_elements_text(case when jsonb_typeof(r.body->'photos') = 'array' then r.body->'photos' else '[]'::jsonb end) p(value)
    where r.collection = 'cellReports' and p.value like 'storage:%'
    order by r.updated_at limit 200;
end $$;

create or replace function public.cell_photo_moved(p_record text, p_photo text, p_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_photo_mover() then raise exception 'No tenés permiso.'; end if;
  if p_url !~ '^https://drive\.google\.com/[A-Za-z0-9/_?=&.-]+$' then raise exception 'Enlace no válido.'; end if;
  update records set updated_at = now(), body = body || jsonb_build_object(
    'photos', coalesce((select jsonb_agg(v) from jsonb_array_elements(body->'photos') v where v <> to_jsonb(p_photo)), '[]'::jsonb),
    'drivePhotos', coalesce(body->'drivePhotos', '[]'::jsonb) || to_jsonb(p_url))
  where id = p_record and collection = 'cellReports' and body->'photos' ? p_photo;
end $$;

-- 6b. Respaldo a Google Drive -------------------------------------------------------------------
-- El programa de Drive (drive/RespaldoDrive.gs) lee los registros con una llave propia que SOLO
-- sirve para leer. En la base se guarda la huella de la llave, nunca la llave.
-- Para crear o cambiar la llave: insert into public.export_tokens (token_hash)
--   values (encode(extensions.digest('LA-LLAVE', 'sha256'), 'hex'));
create table if not exists public.export_tokens (
  token_hash text primary key,
  created_at timestamptz not null default now()
);
alter table public.export_tokens enable row level security;  -- sin reglas: nadie la lee desde afuera

create or replace function public.drive_export(p_token text, p_offset int default 0, p_limit int default 1000)
returns setof jsonb language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from public.export_tokens where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')) then
    raise exception 'Llave de respaldo no válida';
  end if;
  return query
    select jsonb_build_object('id', r.id, 'collection', r.collection, 'church_id', r.church_id,
                              'committee_key', r.committee_key, 'updated_at', r.updated_at, 'body', r.body)
    from public.records r order by r.id offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 1000);
end $$;

-- 6c. Avisos en el celular ------------------------------------------------------------------------
-- Llegan aunque el Portal esté cerrado. La base decide a quién le toca cada aviso (así los datos no
-- salen de acá) y la función "avisos" (supabase/functions/avisos) solo los manda. Cada 5 minutos
-- avisos_tick() mira si hay algo para mandar; si no hay nada, no hace nada.
--   · Un aviso no se repite (push_sent) y no llega si la persona ya hizo lo que tenía que hacer.
--   · Como mucho 2 por día por persona; si hay varios juntos, van en uno. La lista del culto va aparte.
--   · Nunca llevan montos. Nombres de hermanos: solo a pastor, secretaría y junta.
-- Las claves para mandar se crean solas la primera vez y quedan en push_config: nadie las puede leer
-- desde el Portal y no están en el repositorio.
create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  url text,
  public_key text,
  private_key text,
  cron_key text not null default encode(extensions.gen_random_bytes(24), 'hex'),
  cupo int default 10   -- prueba: cuántas personas los pueden activar. Para abrirlo a todos: null.
);
insert into public.push_config (id) values (1) on conflict do nothing;

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  door text not null check (door in ('nacional', 'local')),
  p256dh text not null,
  auth text not null,
  device text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

create table if not exists public.push_sent (
  user_id uuid not null references auth.users(id) on delete cascade,
  clave text not null,
  lote uuid not null,
  aparte boolean not null default false,
  at timestamptz not null default now(),
  primary key (user_id, clave)
);
create index if not exists push_sent_at_idx on public.push_sent (user_id, at);

alter table public.push_config enable row level security;         -- sin reglas: solo las usan
alter table public.push_subscriptions enable row level security;  -- las funciones de abajo
alter table public.push_sent enable row level security;

-- Activar los avisos en este celular.
create or replace function public.push_on(p_door text, p_endpoint text, p_p256dh text, p_auth text, p_device text) returns void
language plpgsql security definer set search_path = public as $$
declare v_cupo int := (select cupo from push_config);
begin
  if auth.uid() is null or not (
    (p_door = 'nacional' and exists (select 1 from memberships where user_id = auth.uid()))
    or (p_door = 'local' and exists (select 1 from local_accounts where user_id = auth.uid() and kind <> 'fotos'))
  ) then raise exception 'Tu cuenta no tiene un espacio en el Portal.'; end if;
  -- Solo los servicios de avisos de Google, Apple, Mozilla y Microsoft.
  if length(p_endpoint) > 1000 or p_endpoint !~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)/' then
    raise exception 'Este navegador no permite avisos. Probá con Chrome o, en iPhone, con Safari.';
  end if;
  if p_p256dh !~ '^[A-Za-z0-9_-]{80,100}$' or p_auth !~ '^[A-Za-z0-9_-]{16,40}$' then raise exception 'No se pudo activar. Probá de nuevo.'; end if;
  perform pg_advisory_xact_lock(hashtext('push_on'));
  if v_cupo is not null and not exists (select 1 from push_subscriptions where user_id = auth.uid())
    and (select count(distinct user_id) from push_subscriptions) >= v_cupo then
    raise exception 'Los avisos están en prueba con un grupo chico. Pronto se abren para todos.';
  end if;
  -- Si en ese celular había entrado otra persona, los avisos pasan a quien entró ahora.
  insert into push_subscriptions (endpoint, user_id, door, p256dh, auth, device)
  values (p_endpoint, auth.uid(), p_door, p_p256dh, p_auth, left(p_device, 40))
  on conflict (endpoint) do update set user_id = excluded.user_id, door = excluded.door, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device;
  delete from push_subscriptions where user_id = auth.uid() and endpoint not in (
    select endpoint from push_subscriptions where user_id = auth.uid() order by created_at desc limit 10);
end $$;

create or replace function public.push_off(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- Botón "Probar aviso": devuelve solo el celular propio, con un tope por hora.
create or replace function public.push_probar(p_endpoint text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  select jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth) into v
  from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
  if v is null then raise exception 'Este celular no tiene los avisos activados.'; end if;
  if (select count(*) from push_sent where user_id = auth.uid() and clave like 'prueba:%' and at > now() - interval '1 hour') >= 10 then
    raise exception 'Ya hiciste varias pruebas. Esperá un rato y probá de nuevo.';
  end if;
  insert into push_sent (user_id, clave, lote, aparte) values (auth.uid(), 'prueba:' || gen_random_uuid(), gen_random_uuid(), true);
  return v;
end $$;

-- Quién tiene los avisos activados (el pastor ve las cuentas de su iglesia; Nacional, todas).
create or replace function public.avisos_activados()
returns table (account_id uuid, celulares int)
language sql stable security definer set search_path = public as $$
  select m.id, (select count(*)::int from push_subscriptions s where s.user_id = m.user_id and s.door = 'nacional')
  from memberships m where is_national_admin() or (m.church_id is not null and can_manage_church(m.church_id))
  union all
  select a.id, (select count(*)::int from push_subscriptions s where s.user_id = a.user_id and s.door = 'local')
  from local_accounts a where is_national_admin() or (a.church_id is not null and can_manage_church(a.church_id))
$$;

-- "Pastor Franklin Salas" → "Franklin". Si la cuenta tiene el nombre de un cargo, no se nombra a nadie.
create or replace function public.aviso_nombre(p_nombre text) returns text
language sql immutable set search_path = '' as $$
  select case when coalesce(p_nombre, '') ~* '·|@|secretar|tesorer|comit|junta|c[eé]lula|administra|congregaci|iglesia' then ''
    else split_part(regexp_replace(trim(coalesce(p_nombre, '')), '^(pastora|pastor|pr|hermana|hermano|hna|hno)\.?(\s+|$)', '', 'i'), ' ', 1) end
$$;

-- El sábado antes del último domingo del mes: el informe se entrega ese día hasta las 23:59.
create or replace function public.vence_informe(p_dia date) returns date
language sql immutable set search_path = '' as $$
  select f - (extract(isodow from f)::int % 7) - 1 from (select (date_trunc('month', p_dia::timestamp) + interval '1 month - 1 day')::date as f) x
$$;

-- Una fecha mal escrita en una ficha no puede frenar los avisos de los demás.
create or replace function public.aviso_fecha(p_texto text) returns date
language plpgsql immutable set search_path = '' as $$
begin
  return case when p_texto ~ '^\d{4}-\d{2}-\d{2}$' then p_texto::date end;
exception when others then return null;
end $$;

-- Personas con avisos activados y qué son en cada iglesia.
create or replace function public.avisos_gente()
returns table (user_id uuid, door text, cargo text, lugar text, comite text, celula text, nombre text)
language sql stable security definer set search_path = public as $$
  select distinct m.user_id, 'nacional', case role_kind(m.role) when 'full' then 'pastor' else role_kind(m.role) end, m.church_id, null::text, null::text, aviso_nombre(m.display_name)
  from memberships m
  where m.church_id is not null and m.space_type in ('church', 'preaching_place')
    and exists (select 1 from push_subscriptions s where s.user_id = m.user_id and s.door = 'nacional')
  union
  select a.user_id, 'local', a.kind, a.church_id, a.committee_key, a.group_id, aviso_nombre(a.display_name)
  from local_accounts a
  where a.kind <> 'fotos' and exists (select 1 from push_subscriptions s where s.user_id = a.user_id and s.door = 'local')
$$;

-- Los avisos que corresponden en un momento dado (hora de Uruguay), sin mirar si ya se mandaron.
-- "claves" identifica cada aviso para no repetirlo; "aparte" es la lista del culto, que no espera.
create or replace function public.avisos_de(p_ahora timestamptz)
returns table (user_id uuid, door text, titulo text, cuerpo text, ruta text, claves text[], aparte boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_ahora timestamp := p_ahora at time zone 'America/Montevideo';
  v_hoy date := v_ahora::date;
  v_hora time := v_ahora::time;
  v_isodow int := extract(isodow from v_ahora);
  v_dias text[] := array['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  v_meses text[] := array['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
  v_mes text := to_char(v_hoy, 'YYYY-MM');
  v_vence date := vence_informe(v_hoy);
  v_manana boolean := v_hora >= '10:00' and v_hora < '13:00';
  v_noche boolean := v_hora >= '19:00' and v_hora < '21:00';
begin
  -- Hora de pasar la lista: 20 minutos después de empezar el culto (secretaría y junta).
  return query
  select g.user_id, g.door, 'Hora de pasar la lista',
    'Dios te bendiga' || case when g.nombre <> '' then ', ' || g.nombre else '' end || '. El culto ya empezó.',
    '/', array['lista:' || s.id || ':' || v_hoy], true
  from avisos_gente() g
  join records s on s.collection = 'serviceSchedules' and coalesce(nullif(s.body->>'preachingPlaceId', ''), s.church_id) = g.lugar
  where g.cargo in ('secretaria', 'junta') and coalesce(s.body->>'status', '') <> 'Inactivo' and s.body->>'day' = v_dias[v_isodow]
    and case when s.body->>'time' ~ '^([01]\d|2[0-3]):[0-5]\d' then
      v_ahora between v_hoy + left(s.body->>'time', 5)::time + interval '20 minutes' and v_hoy + left(s.body->>'time', 5)::time + interval '140 minutes' else false end
    and not avisos_hay_lista(g.lugar, s.id, v_hoy);

  -- Cumpleaños de hoy (pastor y secretaría).
  if v_hora >= '09:00' and v_hora < '13:00' then
    return query
    select g.user_id, g.door,
      case when count(*) = 1 then 'Hoy cumple años ' || min(p.nombre) else 'Hoy cumplen años ' || count(*) || ' personas' end,
      case when count(*) = 1 then 'Un saludo le va a alegrar el día.' else aviso_lista(array_agg(p.nombre order by p.nombre)) || '. Un saludo les va a alegrar el día.' end,
      '/personas', array['cumple:' || g.lugar || ':' || v_hoy], false
    from avisos_gente() g
    join lateral (
      select trim(concat_ws(' ', r.body->>'name', r.body->>'surname')) as nombre from records r
      where r.collection = 'people' and (r.church_id = g.lugar or r.body->>'preachingPlaceId' = g.lugar)
        and coalesce(r.body->>'status', '') <> 'Inactivo' and r.body->>'birthday' ~ '^\d{4}-\d{2}-\d{2}$'
        and right(r.body->>'birthday', 5) = to_char(v_hoy, 'MM-DD')
    ) p on true
    where g.cargo in ('pastor', 'secretaria')
    group by g.user_id, g.door, g.lugar;
  end if;

  if v_manana then
    -- Quien dejó de venir: 5 cultos seguidos o más, una sola vez por persona (lunes; pastor y junta).
    if v_isodow = 1 then
      return query
      select g.user_id, g.door,
        case when count(*) = 1 then min(f.nombre) || ' no viene hace ' || min(f.faltas) || ' cultos' else count(*) || ' personas no vienen hace 5 cultos o más' end,
        case when count(*) = 1 then 'Una visita o un llamado puede ayudar.' else aviso_lista(array_agg(f.nombre order by f.faltas desc, f.nombre)) || '. Una visita puede ayudar.' end,
        '/personas', array_agg('falta:' || f.id || ':' || f.ultima), false
      from avisos_gente() g
      join lateral avisos_ausentes(g.lugar, v_hoy) f on true
      where g.cargo in ('pastor', 'junta')
        and not exists (select 1 from push_sent x where x.user_id = g.user_id and x.clave = 'falta:' || f.id || ':' || f.ultima)
      group by g.user_id, g.door, g.lugar;
    end if;

    -- Ayer hubo culto y nadie pasó la lista (pastor).
    return query
    select g.user_id, g.door, 'Quedó sin pasar la lista de ayer', 'Todavía estás a tiempo. Son 2 minutos.', '/', array['ayer:' || g.lugar || ':' || v_hoy], false
    from avisos_gente() g
    where g.cargo = 'pastor' and exists (
      select 1 from records s where s.collection = 'serviceSchedules' and coalesce(nullif(s.body->>'preachingPlaceId', ''), s.church_id) = g.lugar
        and coalesce(s.body->>'status', '') <> 'Inactivo' and s.body->>'day' = v_dias[extract(isodow from v_hoy - 1)::int]
        and s.created_at < v_hoy - 1 and not avisos_hay_lista(g.lugar, s.id, v_hoy - 1));

    -- Luz, agua, internet…: 3 días antes y el día que vence (tesorería, pastor y secretaría).
    return query
    select g.user_id, g.door,
      case when b.vence = v_hoy then 'Hoy vence: ' else 'El ' || lower(v_dias[extract(isodow from b.vence)::int]) || ' vence: ' end || lower(b.nombre),
      case when b.vence = v_hoy then 'Que no se te pase' || case when g.nombre <> '' then ', ' || g.nombre else '' end || '. ' else '' end || 'Si ya está pago, anotalo en Dinero.',
      '/finanzas', array['pago:' || b.id || ':' || b.vence || ':' || (b.vence - v_hoy)], false
    from avisos_gente() g
    join lateral avisos_servicios(g.lugar, v_hoy) b on b.vence - v_hoy in (0, 3) and not b.pago
    where g.cargo in ('pastor', 'secretaria', 'tesoreria');
  end if;

  -- Informe mensual (pastor y secretaría): miércoles antes, el sábado que vence y el domingo si faltó.
  if (v_hoy = v_vence - 3 and v_noche) or (v_hoy = v_vence and v_manana) or (v_hoy = v_vence + 1 and v_hora >= '09:00' and v_hora < '13:00') then
    return query
    select g.user_id, g.door,
      case v_hoy - v_vence when -3 then 'Se acerca el informe del mes' when 0 then 'Hoy vence el informe del mes' else 'Falta enviar el informe de ' || v_meses[extract(month from v_hoy)::int] end,
      case v_hoy - v_vence when -3 then 'Vence el sábado a las 23:59. Revisá que esté todo anotado.' when 0 then 'Tenés tiempo hasta las 23:59. Dios te bendiga.' else 'Ya casi está: envialo antes de la reunión. Dios te bendiga.' end,
      '/informes', array['informe:' || g.lugar || ':' || v_hoy], false
    from avisos_gente() g
    where g.cargo in ('pastor', 'secretaria') and not exists (
      select 1 from records r where r.collection = 'monthlyReports' and coalesce(nullif(r.body->>'preachingPlaceId', ''), r.church_id) = g.lugar
        and coalesce(nullif(r.body->>'reportType', ''), 'monthly') = 'monthly' and r.body->>'month' = v_mes
        and r.body->>'status' in ('Enviado', 'Recibido', 'Revisado', 'Confirmado', 'Observado'));
  end if;

  if v_noche and v_hoy = v_vence - 3 then
    -- Tesorería: que los números estén antes del informe.
    return query
    select g.user_id, g.door, 'Se acerca el informe del mes', 'Revisá que estén anotadas las entradas y los gastos.', '/finanzas', array['cierre:' || g.lugar || ':' || v_mes], false
    from avisos_gente() g where g.cargo = 'tesoreria';
    -- Informe del comité.
    return query
    select g.user_id, g.door, 'Se acerca el informe del comité', 'Revisá que tengas todo' || case when g.nombre <> '' then ', ' || g.nombre else '' end || '. La reunión es el domingo.', '/', array['comite:' || g.lugar || ':' || g.comite || ':' || v_mes], false
    from avisos_gente() g
    where g.cargo = 'comite' and not exists (
      select 1 from records r where r.collection = 'committeeReports' and r.church_id = g.lugar and r.committee_key = g.comite
        and r.body->>'status' in ('Enviado', 'Revisado') and r.body->>'reportType' = 'monthly' and r.body->>'month' = v_mes);
  end if;

  -- Un comité envió su informe (pastor).
  if v_manana or v_noche then
    return query
    select g.user_id, g.door, aviso_comite(r.committee_key) || ' envió su informe', 'Está listo para que lo revises.', '/comites', array['envio:' || r.id || ':' || coalesce(r.body->>'submittedAt', '')], false
    from avisos_gente() g join records r on r.collection = 'committeeReports' and r.church_id = g.lugar
    where g.cargo = 'pastor' and r.body->>'status' = 'Enviado' and r.updated_at > p_ahora - interval '24 hours' and r.updated_at <= p_ahora;
  end if;

  if v_noche then
    -- Entregas pedidas por los comités nacionales: 7 y 2 días antes (secretaría y líder de ese comité).
    return query
    select g.user_id, g.door, 'Quedan ' || (e.limite - v_hoy) || ' días para una entrega', 'La pidió el Comité Nacional de ' || replace(aviso_comite(e.comite), 'El Comité de ', '') || '.',
      '/tareas', array['entrega:' || e.id || ':' || (e.limite - v_hoy)], false
    from avisos_gente() g
    join lateral (
      select r.id, r.church_id, coalesce(r.committee_key, n.committee_key) as comite,
        aviso_fecha(n.body->>'deadline') as limite
      from records r join records n on n.id = r.body->>'activityId' and n.collection = 'nationalActivities'
      where r.collection = 'activityAssignments' and r.church_id = g.lugar
        and coalesce(nullif(r.body->>'status', ''), 'Pendiente') in ('Pendiente', 'Iniciada', 'Observada') and coalesce(n.body->>'status', '') not in ('Borrador', 'Archivada')
    ) e on e.limite - v_hoy in (2, 7)
    where g.cargo = 'secretaria' or (g.cargo = 'comite' and g.comite = e.comite);

    -- Célula: al día siguiente de la reunión. Si no se sabe qué día se reúnen, el sábado.
    return query
    select g.user_id, g.door, '¿Cómo estuvo la célula?', 'Contanos en 2 minutos. Dios te bendiga' || case when g.nombre <> '' then ', ' || g.nombre else '' end || '.', '/', array['celula:' || g.celula || ':' || v_hoy], false
    from avisos_gente() g join records c on c.id = g.celula and c.collection = 'groups'
    cross join lateral (select array_position(array['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'],
      substring(translate(lower(coalesce(c.body->>'schedule', '')), 'áéíóú', 'aeiou') from 'lunes|martes|miercoles|jueves|viernes|sabado|domingo')) as dia) d
    where g.cargo = 'celula' and extract(isodow from v_hoy - 1)::int = coalesce(d.dia, 5)
      and not exists (select 1 from records r where r.collection = 'cellReports' and r.body->>'groupId' = g.celula and coalesce(r.body->>'removed', '') <> 'Sí'
        and case when coalesce(r.body->>'meetingDate', '') <> '' and d.dia is not null then r.body->>'meetingDate' in ((v_hoy - 1)::text, v_hoy::text)
          else r.body->>'weekStart' <= (v_hoy - 1)::text and r.body->>'weekEnd' >= (v_hoy - 1)::text end);
  end if;

  -- Comités: el sábado, si en la semana no anotaron nada.
  if v_isodow = 6 and v_hora >= '18:00' and v_hora < '21:00' then
    return query
    select g.user_id, g.door, '¿Hicieron algo esta semana?', 'Anotalo ahora y ya queda para el informe.', '/', array['semana:' || g.lugar || ':' || g.comite || ':' || v_hoy], false
    from avisos_gente() g
    where g.cargo = 'comite' and not exists (
      select 1 from records r where r.collection = 'localActivities' and r.church_id = g.lugar and r.committee_key = g.comite
        and coalesce(r.body->>'removed', '') <> 'Sí' and r.body->>'date' between (v_hoy - 5)::text and v_hoy::text);
  end if;
end $$;

-- "Ana Pérez, Juan Silva y 3 más"
create or replace function public.aviso_lista(p_nombres text[]) returns text
language sql immutable set search_path = '' as $$
  select array_to_string(p_nombres[1:3], ', ') || case when cardinality(p_nombres) > 3 then ' y ' || cardinality(p_nombres) - 3 || ' más' else '' end
$$;

create or replace function public.aviso_comite(p_key text) returns text
language sql immutable set search_path = '' as $$
  select case p_key when 'junta' then 'La Junta Local' when 'escuela_dominical' then 'El Comité de Escuela Dominical' when 'jovenes' then 'El Comité de Jóvenes'
    when 'damas' then 'El Comité de Damas Dorcas' when 'caballeros' then 'El Comité de Caballeros' when 'obra_social' then 'El Comité de Obra Social'
    when 'misiones' then 'El Comité de Misiones' when 'comunicaciones' then 'El Comité de Comunicaciones' when 'musica' then 'El Comité de Música' else 'Un comité' end
$$;

-- ¿Ya está la lista de ese culto?
create or replace function public.avisos_hay_lista(p_lugar text, p_horario text, p_dia date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from records e join records a on a.collection = 'attendance' and a.body->>'eventId' = e.id
    where e.collection = 'events' and e.body->>'date' = p_dia::text and coalesce(nullif(e.body->>'preachingPlaceId', ''), e.church_id) = p_lugar
      and coalesce(e.body->>'scheduleId', '') in ('', p_horario))
$$;

-- Faltas seguidas de cada persona, igual que el semáforo del Portal (src/attendance.ts): rojo = 5 o más.
create or replace function public.avisos_ausentes(p_lugar text, p_hoy date)
returns table (id text, nombre text, faltas int, ultima text)
language sql stable security definer set search_path = public as $$
  with listas as (
    select e.body->>'date' as dia, a.church_id, a.body->'people' as vinieron
    from records a join records e on e.id = a.body->>'eventId' and e.collection = 'events'
    where a.collection = 'attendance' and a.church_id = coalesce((select nullif(c.body->>'parentChurchId', '') from records c where c.id = p_lugar and c.collection = 'churches' and c.body->>'isPreachingPlace' = 'Sí'), p_lugar)
      and e.body->>'date' between (p_hoy - 365)::text and p_hoy::text
  ), personas as (
    select p.id, trim(concat_ws(' ', p.body->>'name', p.body->>'surname')) as nombre, left(coalesce(p.body->>'createdAt', ''), 10) as desde,
      (select max(l.dia) from listas l where l.vinieron ? p.id) as ultima
    from records p where p.collection = 'people' and (p.church_id = p_lugar or p.body->>'preachingPlaceId' = p_lugar) and coalesce(p.body->>'status', '') <> 'Inactivo'
  )
  select x.id, x.nombre, x.faltas, x.ultima from (
    select p.*, (select count(*)::int from listas l where l.dia > p.ultima and l.dia >= p.desde) as faltas from personas p where p.ultima is not null
  ) x where x.faltas >= 5
$$;

-- Servicios de la iglesia con su próximo vencimiento (hasta 3 días) y si ya está anotado el pago.
-- Vale como pago un gasto de ese servicio anotado en los 20 días antes del vencimiento.
create or replace function public.avisos_servicios(p_lugar text, p_hoy date)
returns table (id text, nombre text, vence date, pago boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.nombre, v.vence, exists (
    select 1 from records t where t.collection = 'transactions' and coalesce(nullif(t.body->>'preachingPlaceId', ''), t.church_id) = p_lugar and t.body->>'direction' = 'Egreso'
      and t.body->>'date' between (v.vence - 20)::text and p_hoy::text
      and (t.body->>'subCategory' = s.nombre or (coalesce(t.body->>'subCategory', '') = '' and t.body->>'name' ilike '%' || s.nombre || '%')))
  from (
    select r.id, r.body->>'name' as nombre, aviso_fecha(r.body->>'nextDue') as desde,
      case r.body->>'every' when 'Cada 2 meses' then 2 when 'Cada 3 meses' then 3 when 'Cada 6 meses' then 6 when 'Una vez por año' then 12 else 1 end as meses
    from records r where r.collection = 'serviceBills' and coalesce(nullif(r.body->>'preachingPlaceId', ''), r.church_id) = p_lugar
      and coalesce(r.body->>'status', 'Activo') = 'Activo'
  ) s
  cross join lateral (
    select (s.desde + make_interval(months => k * s.meses))::date as vence from generate_series(0, 1200 / s.meses) k
    where s.desde + make_interval(months => k * s.meses) between p_hoy and p_hoy + 3
  ) v
$$;

-- Toma los avisos de este momento, los marca como mandados y devuelve a qué celulares van.
create or replace function public.avisos_tomar(p_ahora timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_dia timestamptz := date_trunc('day', p_ahora at time zone 'America/Montevideo') at time zone 'America/Montevideo';
  v_salida jsonb := '[]';
  v_lote uuid;
  g record;
begin
  perform pg_advisory_xact_lock(hashtext('avisos_tomar'));
  delete from push_sent where at < p_ahora - interval '400 days';
  for g in
    with nuevos as (
      select a.*, row_number() over () as n from avisos_de(p_ahora) a
      where not exists (select 1 from push_sent s where s.user_id = a.user_id and s.clave = any (a.claves))
    )
    select user_id, door, aparte, count(*)::int as cuantos, array_agg(titulo order by n) as titulos, min(cuerpo) as cuerpo, min(ruta) as ruta,
      array(select distinct unnest(x.claves) from nuevos x where x.user_id = o.user_id and x.door = o.door and x.aparte = o.aparte) as claves
    from nuevos o group by user_id, door, aparte
  loop
    if not g.aparte then
      -- Antes de las 10, el saludo espera si a las 10 hay otra cosa: así va todo en un solo aviso.
      if p_ahora < v_dia + interval '10 hours' and exists (
        select 1 from avisos_de(v_dia + interval '10 hours') l where l.user_id = g.user_id and l.door = g.door and not l.aparte and not (l.claves && g.claves)
          and not exists (select 1 from push_sent s where s.user_id = l.user_id and s.clave = any (l.claves))
      ) then continue; end if;
      if (select count(distinct lote) from push_sent where user_id = g.user_id and not aparte and at >= v_dia and at < v_dia + interval '1 day') >= 2 then continue; end if;
    end if;
    v_lote := gen_random_uuid();
    insert into push_sent (user_id, clave, lote, aparte, at) select g.user_id, c, v_lote, g.aparte, p_ahora from unnest(g.claves) c on conflict do nothing;
    v_salida := v_salida || jsonb_build_object(
      'titulo', case when g.cuantos = 1 or g.aparte then g.titulos[1] else 'Tenés ' || g.cuantos || ' avisos para hoy' end,
      'cuerpo', case when g.cuantos = 1 or g.aparte then g.cuerpo else left(array_to_string(g.titulos, ' · '), 220) end,
      'ruta', case when g.cuantos = 1 then g.ruta else '/' end,
      'clave', v_lote, 'segundos', case when g.aparte then 7200 else 43200 end,
      'celulares', (select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)) from push_subscriptions s where s.user_id = g.user_id and s.door = g.door));
  end loop;
  return v_salida;
end $$;

-- Celulares que ya no reciben (se desinstaló el Portal o se quitó el permiso).
create or replace function public.push_muertas(p_endpoints text[]) returns void
language sql security definer set search_path = public as $$ delete from push_subscriptions where endpoint = any (p_endpoints) $$;

-- Guarda la dirección y las claves la primera vez y las devuelve (solo para la función "avisos").
create or replace function public.push_claves(p_url text, p_public text, p_private text) returns jsonb
language sql security definer set search_path = public as $$
  update push_config set url = p_url, private_key = case when public_key is null then p_private else private_key end, public_key = coalesce(public_key, p_public)
  where id = 1  -- Supabase no acepta cambios sin "where" desde afuera
  returning jsonb_build_object('publica', public_key, 'privada', private_key, 'llave', cron_key)
$$;

-- El reloj: cada 5 minutos, y solo si hay algo nuevo, le pide a la función "avisos" que mande.
create or replace function public.avisos_tick() returns void
language plpgsql security definer set search_path = public as $$
declare c push_config;
begin
  select * into c from push_config;
  if c.url is null or not exists (select 1 from push_subscriptions) then return; end if;
  if not exists (select 1 from avisos_de(now()) a where not exists (select 1 from push_sent s where s.user_id = a.user_id and s.clave = any (a.claves))) then return; end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    using c.url || '/functions/v1/avisos', jsonb_build_object('Content-Type', 'application/json', 'x-avisos-llave', c.cron_key), '{}'::jsonb;
end $$;

do $$ begin
  if (select count(*) from pg_available_extensions where name in ('pg_cron', 'pg_net')) = 2 then
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
    perform cron.schedule('avisos-portal', '*/5 * * * *', 'select public.avisos_tick()');
  end if;
end $$;

-- 6d. Quién puede llamar cada función ------------------------------------------------------------
-- Por defecto Postgres deja llamar cualquier función a todos (incluso sin iniciar sesión). Acá se
-- cierra todo y se abre solo lo necesario: las funciones del Portal, solo con sesión iniciada; el
-- respaldo de Drive, con su llave; el historial de cambios, nadie (lo usa la base sola).
revoke all on public.local_accounts, public.export_tokens, public.push_config, public.push_subscriptions, public.push_sent from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
grant execute on function
  public.is_national_admin(), public.is_member(), public.my_church_ids(), public.my_committee_keys(),
  public.my_committee_people(), public.role_kind(text), public.church_role(text),
  public.church_can_read(text, text, jsonb), public.church_can_write(text, text, jsonb),
  public.can_manage_church(text), public.list_memberships(), public.remove_membership(uuid),
  public.assign_membership(text, text, text, text, text, text), public.set_account_password(text, text),
  public.is_local_collection(text), public.local_photo_folder(text, boolean), public.photos_left_today(), public.is_photo_mover(),
  public.local_spaces(), public.local_state(uuid), public.local_save(uuid, text, text, jsonb),
  public.assign_local_account(text, text, text, text, text, text, text), public.list_local_accounts(), public.remove_local_account(uuid),
  public.cell_photos_pending(), public.cell_photo_moved(text, text, text),
  public.push_on(text, text, text, text, text), public.push_off(text), public.push_probar(text), public.avisos_activados()
  to authenticated;
-- Solo para la función "avisos" (entra con la clave del servidor, que nunca sale de Supabase).
grant execute on function public.avisos_tomar(timestamptz), public.push_muertas(text[]), public.push_claves(text, text, text) to service_role;
grant execute on function public.drive_export(text, int, int) to anon;

-- 7. Primer administrador ------------------------------------------------------------------------
-- Es lo único que se hace con SQL. Creá tu usuario en el Portal ("Es mi primera vez"), cambiá el correo
-- de abajo por el tuyo y ejecutá. Todo lo demás (pastores, secretarías, tesorerías, comités) se hace
-- desde el Portal: Configuración → Usuarios y permisos.
--
-- insert into public.memberships (user_id, space_type, role, display_name)
-- select id, 'national_admin', 'Administración Nacional', 'Tu nombre'
-- from auth.users where email = 'tu-correo@gmail.com';
