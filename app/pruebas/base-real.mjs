// Un Supabase en miniatura para las pruebas: corre supabase/schema.sql en un Postgres de verdad (PGlite) y
// contesta a las páginas lo mismo que contestaría internet, con las mismas reglas de permisos.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

export async function realBase() {
  const db = new PGlite({ extensions: { pgcrypto } })
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create schema auth; create schema extensions; create schema storage;
    create extension pgcrypto schema extensions;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, encrypted_password text, updated_at timestamptz);
    create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text default auth.uid()::text, created_at timestamptz default now());
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    grant usage on schema public, auth, storage to anon, authenticated;
    grant execute on all functions in schema auth, storage to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    grant all on storage.objects to authenticated, anon;
  `)
  await db.exec(readFileSync(fileURLToPath(new URL('../supabase/schema.sql', import.meta.url)), 'utf8'))

  const as = (uid, sql, params = []) => db.transaction(async tx => {
    await tx.query(`select set_config('request.uid', $1, true)`, [uid])
    await tx.exec('set local role authenticated')
    return (await tx.query(sql, params)).rows
  })
  const addUser = async (email, password) =>
    (await db.query(`insert into auth.users (email, encrypted_password) values ($1, extensions.crypt($2, extensions.gen_salt('bf', 4))) returning id`, [email, password])).rows[0].id
  const files = new Map()
  const errors = []

  const route = async r => {
    const req = r.request(), u = new URL(req.url()), path = u.pathname
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body ?? null) })
    const body = () => { try { return req.postDataJSON() || {} } catch { return {} } }
    try {
      if (path === '/auth/v1/token') {
        const { email, password } = body()
        const user = (await db.query('select id from auth.users where email = $1 and encrypted_password = extensions.crypt($2, encrypted_password)', [email, password])).rows[0]
        if (!user) return json(400, { error: 'invalid_grant', error_description: 'Invalid login credentials' })
        return json(200, { access_token: `tok-${user.id}`, refresh_token: 'r', expires_in: 3600, user: { id: user.id, email } })
      }
      if (path === '/auth/v1/signup') {
        const { email, password } = body()
        if ((await db.query('select 1 from auth.users where email = $1', [email])).rows.length) return json(422, { msg: 'User already registered' })
        return json(200, { id: await addUser(email, password), email })
      }
      if (path === '/auth/v1/logout') return r.fulfill({ status: 204 })
      if (path.startsWith('/storage/v1/object/sign/fotos/')) {
        const file = files.get(decodeURIComponent(path.split('/sign/fotos/')[1]))
        return file ? r.fulfill({ status: 200, contentType: file.type, body: file.body }) : r.fulfill({ status: 404 })
      }
      const uid = req.headers().authorization?.match(/^Bearer tok-([0-9a-f-]{36})$/)?.[1]
      if (!uid) return json(401, { message: 'JWT inválido' })
      if (path === '/storage/v1/object/sign/fotos') {
        const seen = new Set((await as(uid, `select name from storage.objects where bucket_id = 'fotos'`)).map(o => o.name))
        return json(200, body().paths.map(p => (seen.has(p) ? { path: p, signedURL: `/object/sign/fotos/${p}?token=x`, error: null } : { path: p, signedURL: null, error: 'no encontrado' })))
      }
      if (path.startsWith('/storage/v1/object/fotos/')) {
        const name = decodeURIComponent(path.split('/object/fotos/')[1])
        await as(uid, `insert into storage.objects (bucket_id, name) values ('fotos', $1)`, [name])
        files.set(name, { type: req.headers()['content-type'], body: req.postDataBuffer() })
        return json(200, { Key: `fotos/${name}` })
      }
      if (path.startsWith('/rest/v1/rpc/')) {
        const fn = path.split('/rpc/')[1], args = Object.entries(body())
        const info = (await db.query(`select proretset, prorettype::regtype::text as type from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and proname = $1`, [fn])).rows[0]
        if (!info) return json(404, { code: 'PGRST202', message: `no existe ${fn}` })
        const rows = await as(uid, `select * from public.${fn}(${args.map(([k], i) => `${k} := $${i + 1}`).join(', ')}) as r`, args.map(([, v]) => (v && typeof v === 'object' ? JSON.stringify(v) : v)))
        if (info.type === 'void') return r.fulfill({ status: 204 })
        return json(200, info.proretset ? rows : rows[0]?.r)
      }
      const table = path.replace('/rest/v1/', '')
      if (table === 'memberships' && req.method() === 'GET') return json(200, await as(uid, 'select * from memberships where user_id = $1', [u.searchParams.get('user_id').replace('eq.', '')]))
      if (table === 'records' && req.method() === 'GET') {
        const only = u.searchParams.get('collection')?.replace('eq.', '')
        return json(200, await as(uid, `select id, collection, body from records ${only ? 'where collection = $3' : ''} order by id offset $1 limit $2`, [Number(u.searchParams.get('offset') || 0), Number(u.searchParams.get('limit') || 1000), ...(only ? [only] : [])]))
      }
      if (table === 'records' && req.method() === 'POST') {
        for (const row of body()) {
          await as(uid, `insert into records (id, collection, church_id, committee_key, body, updated_at) values ($1,$2,$3,$4,$5,$6)
            on conflict (id) do update set collection = excluded.collection, church_id = excluded.church_id, committee_key = excluded.committee_key, body = excluded.body, updated_at = excluded.updated_at`,
          [row.id, row.collection, row.church_id, row.committee_key, JSON.stringify(row.body), row.updated_at])
        }
        return r.fulfill({ status: 201 })
      }
      return json(404, { message: `sin simular: ${path}` })
    } catch (e) {
      errors.push(`${req.method()} ${path}: ${e.message}`)
      return json(/row-level|permission denied/i.test(e.message) ? 403 : 400, { code: e.code, message: e.message })
    }
  }
  return { db, as, addUser, route, files, errors }
}
