// Avisos con el Portal cerrado: a quién le toca cada uno y a qué hora (la base de verdad, con horas
// simuladas) y la función que los manda (con los servicios de Google y Apple simulados).
// Uso: node pruebas/avisos-servidor.mjs
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

const schema = readFileSync(fileURLToPath(new URL('../supabase/schema.sql', import.meta.url)), 'utf8')
const db = new PGlite({ extensions: { pgcrypto } })
let failed = 0
const check = (ok, text) => { console.log(`${ok ? '  ✓' : '  ✗'} ${text}`); if (!ok) failed++ }

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth; create schema extensions; create schema storage;
  create extension pgcrypto schema extensions;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, encrypted_password text, updated_at timestamptz);
  create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, created_at timestamptz default now());
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on all functions in schema auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`)
await db.exec(schema)
await db.exec(schema)

const uid = {}
const as = (key, sql, params = [], role = 'authenticated') => db.transaction(async tx => {
  await tx.query(`select set_config('request.uid', $1, true)`, [uid[key] || ''])
  await tx.exec(`set local role ${role}`)
  return (await tx.query(sql, params)).rows
})
const denied = async promise => { try { await promise; return '' } catch (e) { return e.message || 'error' } }

// --- Personas de prueba ---
const P256 = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', AUTH = 'BTBZMqHH6r4Tts7J_aSIgg'
const people = {
  pastor: ['church', 'Pastor', 'Pastor Franklin Prueba'], secretaria: ['church', 'Secretaría', 'Lucía Prueba'], tesoreria: ['church', 'Tesorería', 'Tesorería · Congregación mal'],
  junta: ['junta', null, 'Carlos Prueba'], damas: ['comite', 'damas', 'Ana Prueba'], celula: ['celula', 'cell-1', 'Diego Prueba'],
  otra: ['church', 'Secretaría', 'Marta Otra'], sinAvisos: ['church', 'Secretaría', 'Rosa Prueba'], nacional: ['national_admin', 'Nacional', 'Nacional']
}
for (const [key, [kind, extra, name]] of Object.entries(people)) {
  uid[key] = (await db.query('insert into auth.users (email) values ($1) returning id', [`${key}@prueba.uy`])).rows[0].id
  const lugar = key === 'otra' ? 'sal' : 'mal'
  if (['church', 'national_admin'].includes(kind)) await db.query('insert into memberships (user_id, space_type, church_id, role, display_name) values ($1,$2,$3,$4,$5)', [uid[key], kind, kind === 'church' ? lugar : null, extra, name])
  else await db.query('insert into local_accounts (user_id, kind, church_id, committee_key, group_id, display_name) values ($1,$2,$3,$4,$5,$6)', [uid[key], kind, lugar, kind === 'junta' ? 'junta' : kind === 'comite' ? extra : null, kind === 'celula' ? extra : null, name])
}
const door = key => (['junta', 'damas', 'celula'].includes(key) ? 'local' : 'nacional')
const activate = (key, endpoint = `https://fcm.googleapis.com/fcm/send/${key}`, d = door(key)) => as(key, 'select push_on($1,$2,$3,$4,$5)', [d, endpoint, P256, AUTH, 'Android'])
for (const key of Object.keys(people)) if (key !== 'sinAvisos') await activate(key)

const row = (id, collection, church, committee, body, at = '2026-11-01T12:00:00Z') => db.query(
  `insert into records (id, collection, church_id, committee_key, body, created_at, updated_at) values ($1,$2,$3,$4,$5,$6,$6)
   on conflict (id) do update set body = excluded.body, updated_at = excluded.updated_at`,
  [id, collection, church, committee, JSON.stringify({ id, ...(collection === 'churches' || !church ? {} : { churchId: church }), ...body }), at])
for (const c of ['mal', 'sal']) {
  await row(c, 'churches', c, null, { name: `Congregación ${c}` })
  await row(`dom-${c}`, 'serviceSchedules', c, null, { name: 'Culto', day: 'Domingo', time: '19:00', status: 'Activo' })
}
await row('cell-1', 'groups', 'mal', null, { name: 'Célula Centro', kind: 'Célula', schedule: 'Miércoles 20:00' })

// Qué recibiría cada uno a una hora de Uruguay. Con "tomar" además queda como mandado.
const at = hour => `${hour}:00-03:00`
const names = Object.fromEntries(Object.entries(uid).map(([k, v]) => [v, k]))
const clear = () => db.exec('delete from push_sent')
const send = async (hour) => {
  const list = (await as('', 'select avisos_tomar($1) as r', [at(hour)], 'service_role'))[0].r
  return list.map(n => ({ who: n.celulares[0].endpoint.split('/').pop(), title: n.titulo, body: n.cuerpo, to: n.ruta }))
}
const who = list => list.map(n => n.who).sort().join(',')

console.log('\nLista del culto')
let got = await send('2026-12-06T19:15')
check(!got.some(n => n.title.includes('lista')), 'antes de los 20 minutos no avisa')
got = await send('2026-12-06T19:20')
check(who(got.filter(n => n.title === 'Hora de pasar la lista')) === 'junta,otra,secretaria', 'a los 20 minutos avisa a secretaría y junta de cada iglesia, y a nadie más')
check(got.find(n => n.who === 'secretaria').body === 'Dios te bendiga, Lucía. El culto ya empezó.', 'con el trato cálido y su nombre')
check((await send('2026-12-06T19:25')).length === 0, 'no se repite')
await clear()
await row('ev-1', 'events', 'mal', null, { name: 'Culto', date: '2026-12-06', scheduleId: 'dom-mal' })
await row('at-1', 'attendance', 'mal', null, { eventId: 'ev-1', people: [] })
check(who(await send('2026-12-06T19:30')) === 'otra', 'si ya pasaron la lista, a esa iglesia no le llega')
await clear()
check((await send('2026-12-07T10:00')).length === 0, 'al otro día no molesta al pastor si la lista está')
await db.exec(`delete from records where id in ('at-1','ev-1')`)
got = await send('2026-12-07T10:05')
check(who(got) === 'pastor' && got[0].title === 'Quedó sin pasar la lista de ayer', 'si nadie la pasó, el pastor se entera a la mañana siguiente')

console.log('\nCumpleaños y quien dejó de venir')
await clear()
await row('p-1', 'people', 'mal', null, { name: 'Marta', surname: 'Silva', birthday: '1980-12-08', status: 'Persona vinculada', createdAt: '2026-01-01' })
got = await send('2026-12-08T09:00')
check(who(got) === 'pastor,secretaria' && got[0].title === 'Hoy cumple años Marta Silva', 'el cumpleaños llega a las 9 a pastor y secretaría')
check((await send('2026-12-08T08:55')).length === 0, 'nunca antes de las 9')
for (let i = 0; i < 6; i++) {
  await row(`ev-f${i}`, 'events', 'mal', null, { name: 'Culto', date: `2026-11-${String(5 + i * 4).padStart(2, '0')}` })
  await row(`at-f${i}`, 'attendance', 'mal', null, { eventId: `ev-f${i}`, people: i === 0 ? ['p-1'] : ['p-2'] })
}
await row('p-2', 'people', 'mal', null, { name: 'Fiel', surname: 'Siempre', status: 'Persona vinculada', createdAt: '2026-01-01' })
await clear()
await row('ev-lunes', 'events', 'mal', null, { name: 'Culto', date: '2026-12-13', scheduleId: 'dom-mal' })
await row('at-lunes', 'attendance', 'mal', null, { eventId: 'ev-lunes', people: ['p-2'] })
got = await send('2026-12-14T10:00')
check(who(got) === 'junta,pastor' && got[0].title === 'Marta Silva no viene hace 6 cultos', `el lunes, pastor y junta saben quién dejó de venir: «${got[0]?.title}»`)
check((await send('2026-12-21T10:00')).every(n => !n.title.includes('Marta')), 'el lunes siguiente no se repite la misma persona')

console.log('\nLuz, agua y servicios')
await clear()
await row('luz', 'serviceBills', 'mal', null, { name: 'Luz', nextDue: '2026-10-18', every: 'Cada mes', status: 'Activo' })
await row('rota', 'serviceBills', 'mal', null, { name: 'Gas', nextDue: '2026-02-31', every: 'Cada mes', status: 'Activo' })
got = await send('2026-12-15T10:00')
check(who(got) === 'pastor,secretaria,tesoreria' && got[0].title === 'El viernes vence: luz', '3 días antes avisa a tesorería, pastor y secretaría')
await clear()
check((await send('2026-12-16T10:00')).length === 0, 'los días del medio no molesta')
got = await send('2026-12-18T10:00')
check(got.length === 3 && got[0].title === 'Hoy vence: luz', 'el día que vence, vuelve a avisar')
await clear()
await row('tx', 'transactions', 'mal', null, { name: 'UTE', direction: 'Egreso', subCategory: 'Luz', date: '2026-12-14', amount: '2500' })
check((await send('2026-12-18T10:00')).length === 0, 'si ya se anotó el pago, no avisa')
check((await send('2027-01-18T10:00')).some(n => n.title === 'Hoy vence: luz'), 'y al mes siguiente vuelve a avisar')

console.log('\nInforme mensual: último domingo del mes (27/12), vence el sábado 26 a las 23:59')
const due = async day => (await db.query('select vence_informe($1)::text as d', [day])).rows[0].d
check(await due('2026-12-01') === '2026-12-26' && await due('2027-01-10') === '2027-01-30' && await due('2027-02-28') === '2027-02-27', 'la fecha sale bien, también si el mes termina en domingo')
await clear()
await row('act-1', 'localActivities', 'mal', 'damas', { date: '2026-12-22', name: 'Visita', committeeKey: 'damas' }, '2026-12-22T12:00:00Z')
got = await send('2026-12-23T19:00')
check(who(got) === 'damas,otra,pastor,secretaria,tesoreria', 'el miércoles a las 19 avisa a pastor, secretaría, tesorería y comités')
check(got.find(n => n.who === 'pastor').body.includes('sábado a las 23:59'), 'dice que vence el sábado a las 23:59')
await row('inf', 'monthlyReports', 'mal', null, { month: '2026-12', reportType: 'monthly', status: 'Enviado' })
check(who((await send('2026-12-26T10:00'))) === 'otra', 'el sábado solo le llega a la iglesia que todavía no lo mandó')
got = await send('2026-12-27T09:00')
check(who(got) === 'otra' && got[0].title === 'Falta enviar el informe de diciembre', 'el domingo a la mañana avisa que faltó')

console.log('\nComités, entregas y células')
await clear()
await row('crep', 'committeeReports', 'mal', 'damas', { status: 'Enviado', month: '2026-12', reportType: 'monthly', submittedAt: 'x', committeeKey: 'damas' }, '2026-12-16T15:00:00Z')
got = await send('2026-12-16T19:00')
check(who(got) === 'pastor' && got[0].title === 'El Comité de Damas Dorcas envió su informe', 'el pastor se entera cuando un comité manda su informe')
await clear()
check((await send('2026-12-26T18:00')).every(n => n.who !== 'damas'), 'el sábado no le pregunta al comité que ya anotó algo en la semana')
got = await send('2026-12-19T18:00')
check(who(got) === 'damas' && got[0].title === '¿Hicieron algo esta semana?', 'y sí al que no anotó nada')
await clear()
got = await send('2026-12-17T19:00')
check(who(got) === 'celula' && got[0].body === 'Contanos en 2 minutos. Dios te bendiga, Diego.', 'la célula recibe su aviso al día siguiente de reunirse')
await clear()
await row('cr', 'cellReports', 'mal', null, { groupId: 'cell-1', meetingDate: '2026-12-16', weekStart: '2026-12-14', weekEnd: '2026-12-20' })
check((await send('2026-12-17T19:00')).length === 0, 'si ya mandó el informe, no')
await row('nat', 'nationalActivities', null, 'damas', { name: 'Culto misionero', deadline: '2026-12-13', status: 'Publicada' })
await row('asig', 'activityAssignments', 'mal', 'damas', { activityId: 'nat', status: 'Pendiente' })
got = await send('2026-12-11T19:00')
check(who(got) === 'damas,secretaria' && got[0].title === 'Quedan 2 días para una entrega', 'la entrega nacional avisa a secretaría y al líder de ese comité')

console.log('\nPocos y juntos')
await clear()
await row('p-3', 'people', 'mal', null, { name: 'Juan', surname: 'Sosa', birthday: '1990-01-15', status: 'Persona vinculada', createdAt: '2027-01-15' })
await row('agua', 'serviceBills', 'mal', null, { name: 'Agua', nextDue: '2027-01-15', every: 'Cada 2 meses', status: 'Activo' })
check(!(await send('2027-01-15T09:00')).length, 'si a las 10 hay otra cosa, el cumpleaños espera')
got = await send('2027-01-15T10:00')
const joined = got.find(n => n.who === 'pastor')
check(got.filter(n => n.who === 'pastor').length === 1 && /^Tenés 3 avisos para hoy$/.test(joined.title) && joined.body.includes('Juan Sosa') && joined.body.includes('agua'), `y llegan juntos: «${joined.title}: ${joined.body}»`)
await db.query(`insert into push_sent (user_id, clave, lote, at) values ($1, 'x1', gen_random_uuid(), $2)`, [uid.pastor, at('2027-01-15T10:30')])
await row('inf', 'monthlyReports', 'mal', null, { month: '2027-01', reportType: 'monthly', status: 'Borrador' })
await row('crep', 'committeeReports', 'mal', 'damas', { status: 'Enviado', submittedAt: 'y', committeeKey: 'damas' }, '2027-01-15T18:00:00Z')
check(!(await send('2027-01-15T19:00')).some(n => n.who === 'pastor'), 'nunca más de 2 por día')
// Dos meses enteros, en una sola pasada: cada hora del día en que algo empieza o termina, y la noche.
const all = (await db.query(`select titulo || ' ' || cuerpo as t, aparte, extract(hour from h at time zone 'America/Montevideo')::int as h
  from generate_series(timestamptz '2026-12-01 00:00-03', '2027-01-31', interval '1 hour') h, lateral avisos_de(h)
  where extract(hour from h at time zone 'America/Montevideo') in (0, 6, 8, 9, 10, 13, 18, 19, 20, 21, 23)`)).rows
const every = all.map(r => r.t)
check(every.length > 50 && !every.some(t => /\$|2500|\d{4,}|null/i.test(t)), `ningún aviso de dos meses lleva montos ni textos rotos (${every.length} revisados)`)
const quiet = [...new Set(all.filter(r => !r.aparte).map(r => r.h))].sort((a, b) => a - b)
check(quiet[0] >= 9 && quiet.at(-1) < 21, `todos entre las 9 y las 21 (${quiet.join(', ')})`)

console.log('\nSeguridad')
for (const table of ['push_config', 'push_subscriptions', 'push_sent']) check(!(await as('pastor', `select * from ${table}`).catch(() => [])).length, `nadie lee ${table}`)
for (const sql of ['select avisos_tomar(now())', `select push_claves('x','y','z')`, `select push_muertas(array['x'])`, 'select * from avisos_de(now())', 'select * from avisos_gente()', 'select avisos_tick()'])
  check(Boolean(await denied(as('pastor', sql))), `una persona no puede llamar ${sql.match(/(\w+)\(/)[1]}`)
check(Boolean(await denied(as('pastor', `select push_probar('https://fcm.googleapis.com/fcm/send/secretaria')`))), 'nadie puede mandarle una prueba a otro celular')
check(Boolean(await denied(activate('pastor', 'https://malo.com/x'))), 'solo acepta los servicios de avisos conocidos')
check(Boolean(await denied(activate('pastor', 'https://malo.com/https://fcm.googleapis.com/'))) && Boolean(await denied(activate('pastor', 'https://fcm.googleapis.com.malo.com/x'))), 'ni direcciones que se les parecen')
const seen = await as('pastor', 'select * from avisos_activados()')
const accounts = (await db.query(`select id, user_id from memberships union select id, user_id from local_accounts`)).rows
const phones = Object.fromEntries(seen.map(s => [names[accounts.find(a => a.id === s.account_id).user_id], s.celulares]))
check(phones.junta === 1 && phones.sinAvisos === 0 && phones.otra === undefined, 'el pastor ve quién tiene avisos en su iglesia, y nada de otra')
check((await as('secretaria', 'select * from avisos_activados()')).length === 0, 'los demás no ven esa lista')
await db.exec('update push_config set cupo = 8')
check(/prueba con un grupo/.test(await denied(activate('sinAvisos'))), 'mientras dura la prueba hay un cupo de personas')
await as('sinAvisos', `select push_off('https://fcm.googleapis.com/fcm/send/junta')`)
check((await db.query(`select count(*)::int as n from push_subscriptions`)).rows[0].n === 8, 'nadie puede apagarle los avisos a otro')
await as('nacional', `select set_account_password('junta@prueba.uy', 'clave-nueva-1')`)
check((await db.query(`select count(*)::int as n from push_subscriptions where user_id = $1`, [uid.junta])).rows[0].n === 0, 'al cambiar la contraseña (celular perdido) dejan de llegar avisos ahí')
await activate('damas', 'https://fcm.googleapis.com/fcm/send/pastor', 'local')
check((await db.query(`select user_id from push_subscriptions where endpoint like '%/pastor'`)).rows[0].user_id === uid.damas, 'en un celular compartido, los avisos son de quien entró último')
await activate('pastor', 'https://fcm.googleapis.com/fcm/send/pastor')

console.log('\nLa función que manda')
const { atender, cifrar, firmar, unb64, b64 } = await import('../supabase/functions/avisos/index.ts')
// Ejemplo oficial del estándar (RFC 8291, apéndice A): si coincide, cualquier celular lo puede abrir.
const pub = unb64('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8')
const par = {
  publicKey: await crypto.subtle.importKey('raw', pub, { name: 'ECDH', namedCurve: 'P-256' }, true, []),
  privateKey: await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', x: b64(pub.slice(1, 33)), y: b64(pub.slice(33)) }, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
}
const sealed = b64(await cifrar('When I grow up, I want to be a watermelon', { p256dh: P256, auth: AUTH }, { par, salt: unb64('DGv6ra1nlYgDCS1FRnbzlw') }))
check(sealed === 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN', 'el cifrado coincide con el ejemplo oficial del estándar')

// Base y servicios de avisos simulados: la función habla con la base de prueba de verdad.
globalThis.Deno = { env: { get: name => ({ SUPABASE_URL: 'https://pn-prueba.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'servidor' })[name] } }
const pushes = []
const gone = new Set(['otra'])
globalThis.fetch = async (url, init) => {
  if (String(url).includes('/rest/v1/rpc/')) {
    const fn = String(url).split('/rpc/')[1], args = JSON.parse(init.body), keys = Object.keys(args)
    const key = init.headers.Authorization === 'Bearer servidor' ? '' : init.headers.Authorization.replace('Bearer ', '')
    if (fn === 'avisos_tomar') args.p_ahora = at('2027-02-07T19:30'), keys.push('p_ahora')
    try {
      const rows = await as(key, `select ${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, Object.values(args), key ? 'authenticated' : 'service_role')
      return Response.json(rows[0].r)
    } catch (e) { return Response.json({ message: e.message }, { status: 400 }) }
  }
  pushes.push({ url: String(url), headers: init.headers, bytes: init.body.length })
  return new Response(null, { status: gone.has(String(url).split('/').pop()) ? 410 : 201 })
}
const call = (body, headers = {}) => atender(new Request('https://x/functions/v1/avisos', { method: 'POST', headers, body: JSON.stringify(body) }))
const key = (await (await call({ accion: 'clave' })).json()).clave
check(unb64(key).length === 65, 'crea sola su clave la primera vez y entrega solo la pública')
const saved = (await db.query('select * from push_config')).rows[0]
check(saved.public_key === key && saved.url === 'https://pn-prueba.supabase.co' && JSON.parse(saved.private_key).d, 'la privada queda guardada en la base')
await as('', `select push_claves('https://pn-prueba.supabase.co','otra-clave','otra')`, [], 'service_role')
check((await db.query('select public_key from push_config')).rows[0].public_key === key, 'y no cambia nunca más, así nadie tiene que volver a activar')
const token = (await firmar('https://web.push.apple.com/abc', { publica: key, privada: saved.private_key }, 'https://x.uy')).match(/^vapid t=(\S+)\.(\S+)\.(\S+), k=(\S+)$/)
const verify = await crypto.subtle.importKey('raw', unb64(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
check(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verify, unb64(token[3]), new TextEncoder().encode(`${token[1]}.${token[2]}`)) && JSON.parse(atob(token[2])).aud === 'https://web.push.apple.com', 'la firma es válida para Apple y Google')
check((await call({ accion: 'probar', endpoint: 'https://fcm.googleapis.com/fcm/send/secretaria' }, { authorization: 'Bearer secretaria' })).ok && pushes.length === 1 && pushes[0].url.endsWith('/secretaria'), '«Probar aviso» manda solo al celular propio')
check(!(await call({ accion: 'probar', endpoint: 'https://fcm.googleapis.com/fcm/send/pastor' }, { authorization: 'Bearer secretaria' })).ok && pushes.length === 1, 'y no a otro')
check((await call({}, { 'x-avisos-llave': 'adivino' })).status === 401 && !(await call({})).ok && pushes.length === 1, 'sin la llave de la base nadie puede hacer que mande')
await activate('junta').catch(() => undefined)
await db.exec('update push_config set cupo = null')
await activate('junta')
const result = await (await call({}, { 'x-avisos-llave': saved.cron_key })).json()
check(result.ok === 2 && result.muerta === 1, `a la hora del culto manda los avisos (${JSON.stringify(result)})`)
check(pushes.at(-1).headers['Content-Encoding'] === 'aes128gcm' && /^\d+$/.test(pushes.at(-1).headers.TTL), 'cifrados y con vencimiento, para que no lleguen tarde')
check((await db.query(`select count(*)::int as n from push_subscriptions where endpoint like '%/otra'`)).rows[0].n === 0, 'si alguien desinstaló el Portal, se quita su celular')

console.log(failed ? `\n✗ Avisos: ${failed} problema(s).` : '\n✓ Avisos: todo bien.')
process.exitCode = failed ? 1 : 0
