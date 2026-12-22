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
    when 'tesoreria' then p_collection in ('transactions', 'monthlyReports', 'churches', 'events', 'groups', 'serviceSchedules', 'activityAssignments')
    when 'secretaria' then not (p_collection = 'transactions' and p_body->>'category' = 'Diezmo')
    else true end
$$;

create or replace function public.church_can_write(p_church text, p_collection text, p_body jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select case role_kind(church_role(p_church))
    when 'tesoreria' then p_collection = 'transactions'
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
  -- Cierra la sesión en todos los celulares donde estaba abierta esa cuenta.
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

-- 6c. Quién puede llamar cada función ------------------------------------------------------------
-- Por defecto Postgres deja llamar cualquier función a todos (incluso sin iniciar sesión). Acá se
-- cierra todo y se abre solo lo necesario: las funciones del Portal, solo con sesión iniciada; el
-- respaldo de Drive, con su llave; el historial de cambios, nadie (lo usa la base sola).
revoke all on public.local_accounts, public.export_tokens from anon, authenticated;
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
  public.cell_photos_pending(), public.cell_photo_moved(text, text, text)
  to authenticated;
grant execute on function public.drive_export(text, int, int) to anon;

-- 7. Primer administrador ------------------------------------------------------------------------
-- Es lo único que se hace con SQL. Creá tu usuario en el Portal ("Es mi primera vez"), cambiá el correo
-- de abajo por el tuyo y ejecutá. Todo lo demás (pastores, secretarías, tesorerías, comités) se hace
-- desde el Portal: Configuración → Usuarios y permisos.
--
-- insert into public.memberships (user_id, space_type, role, display_name)
-- select id, 'national_admin', 'Administración Nacional', 'Tu nombre'
-- from auth.users where email = 'tu-correo@gmail.com';
