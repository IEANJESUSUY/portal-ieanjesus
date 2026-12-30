// Seguridad de la base: corre supabase/schema.sql en un Postgres de verdad (PGlite, adentro de Node) y
// prueba qué puede y qué no puede hacer cada cuenta, como si alguien hubiera robado un celular.
// Uso: node pruebas/seguridad.mjs
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

const schema = readFileSync(fileURLToPath(new URL('../supabase/schema.sql', import.meta.url)), 'utf8')
const db = new PGlite({ extensions: { pgcrypto } })
let failed = 0
process.on('uncaughtException', e => { console.error('  ✗ se cortó:', e.message, e.where || '', String(e.stack).match(/seguridad\.mjs:\d+/)?.[0] || ''); process.exit(1) })
const check = (ok, text) => { console.log(`${ok ? '  ✓' : '  ✗'} ${text}`); if (!ok) failed++ }

// Lo mínimo de Supabase que usa el esquema.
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
await db.exec(schema)
await db.exec(schema) // Se puede volver a pegar sin romper nada.
check(true, 'el SQL se pega entero, y se puede volver a pegar')

const uid = {}
for (const [key, email] of Object.entries({
  nacional: 'nacional@prueba.uy', pastorMal: 'pastor.mal@prueba.uy', pastorSal: 'pastor.sal@prueba.uy', comNac: 'comite.damas@cuentas.ieanjesus.uy',
  secSal: 'secretaria.salto@cuentas.ieanjesus.uy', dorcas: 'dorcas.maldonado@cuentas.ieanjesus.uy', jovenes: 'jovenes.maldonado@cuentas.ieanjesus.uy',
  dorcasSal: 'dorcas.salto@cuentas.ieanjesus.uy', celula: 'celula.centro@cuentas.ieanjesus.uy', junta: 'junta.maldonado@cuentas.ieanjesus.uy',
  fotos: 'fotos.drive@cuentas.ieanjesus.uy', nadie: 'curioso@prueba.uy', libre: 'libre@cuentas.ieanjesus.uy'
})) uid[key] = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id

// Ejecuta como una persona conectada (con las reglas puestas), igual que desde internet.
const as = (key, sql, params = [], role = 'authenticated') => db.transaction(async tx => {
  await tx.query(`select set_config('request.uid', $1, true)`, [uid[key] || ''])
  await tx.exec(`set local role ${role}`)
  return (await tx.query(sql, params)).rows
})
const denied = async promise => { try { await promise; return '' } catch (e) { return e.message || 'error' } }
const row = (id, collection, church, committee, body) => db.query(
  'insert into records (id, collection, church_id, committee_key, body) values ($1,$2,$3,$4,$5)',
  [id, collection, church, committee, JSON.stringify({ id, ...(collection === 'churches' ? {} : { churchId: church || '' }), ...(committee && collection !== 'activityAssignments' ? { committeeKey: committee } : {}), ...body })])

await db.query(`insert into memberships (user_id, space_type, church_id, committee_key, role, display_name) values
  ('${uid.nacional}','national_admin',null,null,'Administración Nacional','Nacional'),
  ('${uid.pastorMal}','church','mal',null,'Pastor','Pastor Maldonado'),
  ('${uid.pastorSal}','church','sal',null,'Pastor','Pastor Salto'),
  ('${uid.secSal}','church','sal',null,'Secretaría','Secretaría Salto'),
  ('${uid.comNac}','national_committee',null,'damas','Comité','Damas Nacional')`)
const day = new Date().toISOString().slice(0, 10)
for (const c of ['mal', 'sal']) {
  await row(c, 'churches', c, null, { name: `Congregación ${c}`, city: c, pastor: `Pastor ${c}`, phone: '099111222' })
  await row(`p1-${c}`, 'people', c, null, { name: 'Ana', surname: c, phone: '098000111', address: 'Calle 123', birthday: '1990-05-01', gender: 'Femenino', status: 'Persona vinculada' })
  await row(`tithe-${c}`, 'transactions', c, null, { name: 'Diezmos', category: 'Diezmo', amount: '99999', date: day })
  await row(`ev-${c}`, 'events', c, null, { name: 'Culto', date: day, kind: 'Culto', notes: 'nota privada' })
  await row(`cell-${c}`, 'groups', c, null, { name: 'Célula Centro', kind: 'Célula' })
  await row(`cell2-${c}`, 'groups', c, null, { name: 'Célula Norte', kind: 'Célula' })
  await row(`as-${c}`, 'activityAssignments', c, 'damas', { name: 'Culto misionero', activityId: 'nat-1', status: 'Pendiente', feedback: '' })
}
await row('nat-1', 'nationalActivities', null, 'damas', { name: 'Culto misionero', kind: 'Culto misionero', date: day, instructions: 'Contar cómo fue', status: 'Publicada' })
await row('nat-2', 'nationalActivities', null, 'jovenes', { name: 'Campamento', kind: 'Campamento', status: 'Publicada' })
await row('as-jov', 'activityAssignments', 'mal', 'jovenes', { name: 'Campamento', activityId: 'nat-2', status: 'Pendiente' })

const assign = (who, email, kind, church, committee = '', group = '', role = 'Presidenta') =>
  as(who, 'select assign_local_account($1,$2,$3,$4,$5,$6,$7)', [email, kind, church, committee, group, role, email.split('@')[0]])
await assign('pastorMal', 'dorcas.maldonado@cuentas.ieanjesus.uy', 'comite', 'mal', 'damas')
await assign('pastorMal', 'jovenes.maldonado@cuentas.ieanjesus.uy', 'comite', 'mal', 'jovenes')
await assign('pastorMal', 'celula.centro@cuentas.ieanjesus.uy', 'celula', 'mal', '', 'cell-mal', 'Líder')
await assign('pastorMal', 'junta.maldonado@cuentas.ieanjesus.uy', 'junta', 'mal', '', '', 'Secretaria')
await assign('pastorSal', 'dorcas.salto@cuentas.ieanjesus.uy', 'comite', 'sal', 'damas')
await assign('nacional', 'fotos.drive@cuentas.ieanjesus.uy', 'fotos', null)
const account = {}
for (const key of ['dorcas', 'jovenes', 'celula', 'junta', 'dorcasSal']) account[key] = (await as(key, 'select * from local_spaces()'))[0].id
check(true, 'el pastor crea las cuentas de sus comités, células y junta')
check(Boolean(await denied(assign('pastorMal', 'libre@cuentas.ieanjesus.uy', 'comite', 'sal', 'damas'))), 'un pastor no puede crear cuentas en otra iglesia')
check(Boolean(await denied(assign('pastorMal', 'secretaria.salto@cuentas.ieanjesus.uy', 'comite', 'mal', 'damas'))), 'un pastor no puede tomar la cuenta de otra iglesia')
check(Boolean(await denied(assign('pastorMal', 'libre@cuentas.ieanjesus.uy', 'fotos', null))), 'solo Nacional crea la cuenta que pasa las fotos al Drive')
check(Boolean(await denied(assign('dorcas', 'libre@cuentas.ieanjesus.uy', 'comite', 'mal', 'jovenes'))), 'una líder no puede crear cuentas')

const save = (key, collection, id, body, acc = account[key]) =>
  as(key, 'select local_save($1,$2,$3,$4) as r', [acc, collection, id, JSON.stringify(body)]).then(r => r[0].r)
const state = async (key, acc = account[key]) => (await as(key, 'select local_state($1) as r', [acc]))[0].r
const act = { name: 'Visita a la familia Pérez', kind: 'Visita', date: day, description: 'Oramos con ellos', photos: ['storage:mal/local-damas/a1.webp'] }

console.log('\nCelular robado de una líder de Dorcas')
for (const table of ['records', 'memberships', 'local_accounts', 'audit', 'export_tokens', 'storage.objects']) {
  const rows = await as('dorcas', `select * from ${table}`).catch(() => [])
  check(rows.length === 0, `no lee nada de la tabla ${table}`)
}
for (const [text, sql] of [
  ['insertar', `insert into records (id, collection, church_id, committee_key, body) values ('x1','localActivities','mal','damas','{"churchId":"mal","committeeKey":"damas"}')`],
  ['hacerse administradora', `insert into memberships (user_id, space_type) values ('${uid.dorcas}', 'national_admin')`],
  ['darse otra cuenta local', `insert into local_accounts (user_id, kind, church_id, committee_key) values ('${uid.dorcas}', 'comite', 'sal', 'damas')`]
]) check(Boolean(await denied(as('dorcas', sql))), `no puede ${text} directo en la base`)
await as('dorcas', `update records set body = '{}'`)
await as('dorcas', 'delete from records')
check((await db.query(`select count(*)::int as n from records where body <> '{}'`)).rows[0].n === 17, 'no puede cambiar ni borrar nada directo')

await save('dorcas', 'localActivities', 'act-dorcas-1', act)
await save('dorcas', 'localMoney', 'mon-dorcas-1', { name: 'Colecta', kind: 'Colecta', direction: 'Ingreso', amount: '1500', date: day })
await save('jovenes', 'localActivities', 'act-jovenes-1', { name: 'Ensayo', kind: 'Ensayo', date: day })
await save('dorcasSal', 'localActivities', 'act-salto-1', { name: 'Reunión', kind: 'Reunión', date: day })
const seen = await state('dorcas')
const text = JSON.stringify(seen)
check(['act-dorcas-1', 'mon-dorcas-1', 'as-mal', 'nat-1'].every(id => seen.some(r => r.id === id)), 've sus actividades, su dinero y su entrega nacional')
check(!/act-jovenes|act-salto|as-sal|as-jov|nat-2/.test(text), 'no ve otros comités ni otras iglesias')
check(!/09[89]\d{6}|Calle 123|99999|"Ana"/.test(text), 'no ve personas, teléfonos, direcciones ni diezmos')
check(Boolean(await denied(state('dorcas', account.jovenes))), 'no puede pedir los datos con la cuenta de otro comité')
check(Boolean(await denied(save('dorcas', 'localActivities', 'act-dorcas-9', act, account.junta))), 'no puede guardar con la cuenta de la junta')
const forged = await save('dorcas', 'localActivities', 'act-dorcas-2', { ...act, photos: [], churchId: 'sal', committeeKey: 'jovenes', loadedBy: 'El Pastor' })
check(forged.churchId === 'mal' && forged.committeeKey === 'damas' && forged.loadedBy === 'dorcas.maldonado', 'si falsea iglesia, comité o autor, la base pone los verdaderos')
check(Boolean(await denied(save('dorcas', 'localActivities', 'act-jovenes-1', act))), 'no puede pisar una ficha de otro comité')
check(Boolean(await denied(save('dorcas', 'localActivities', 'tithe-mal', act))), 'no puede pisar un diezmo ni otra ficha de la iglesia')
for (const c of ['transactions', 'people', 'churches', 'monthlyReports', 'nationalActivities', 'attendance', 'events', 'cellReports', 'groups']) {
  check(Boolean(await denied(save('dorcas', c, 'nuevo-123', { name: 'x', date: day }))), `no puede guardar en ${c}`)
}
check(Boolean(await denied(save('dorcas', 'localActivities', 'act-dorcas-3', { ...act, photos: ['storage:mal/_/recibo.webp'] }))), 'no puede apuntar a una foto que no es suya')
check(Boolean(await denied(save('dorcas', 'localActivities', 'act-dorcas-3', { ...act, description: 'x'.repeat(70000) }))), 'no puede llenar la base con textos gigantes')
check(Boolean(await denied(save('dorcas', 'localMoney', 'mon-dorcas-2', { name: 'x', amount: '-50', date: day }))), 'no acepta montos negativos')
for (const fn of ['list_memberships', 'list_local_accounts']) check((await as('dorcas', `select * from ${fn}()`)).length === 0, `no ve la lista de cuentas (${fn})`)
for (const [what, sql] of [
  ['cambiar la contraseña del pastor', `select set_account_password('pastor.mal@prueba.uy', 'clavenueva1')`],
  ['cambiar la contraseña de otra líder', `select set_account_password('jovenes.maldonado@cuentas.ieanjesus.uy', 'clavenueva1')`],
  ['darse permiso de administradora', `select assign_membership('dorcas.maldonado@cuentas.ieanjesus.uy','national_admin','','','x','x')`],
  ['bajar el respaldo completo', `select drive_export('adivino')`],
  ['ver las fotos de células', 'select * from cell_photos_pending()'],
  ['usar funciones internas', `select pick('{}', array['a'])`]
]) check(Boolean(await denied(as('dorcas', sql))), `no puede ${what}`)

console.log('\nFotos')
const photo = (key, name) => as(key, `insert into storage.objects (bucket_id, name) values ('fotos', $1)`, [name])
await db.query(`insert into storage.objects (bucket_id, name, owner_id) values ('fotos','mal/_/recibo.webp','x'),('fotos','mal/local-jovenes/j1.webp','x'),('fotos','sal/local-damas/s1.webp','x'),('fotos','mal/celula-cell2-mal/n1.webp','x')`)
await photo('dorcas', 'mal/local-damas/a1.webp')
await photo('dorcas', 'mal/damas/m1.webp')
await photo('celula', 'mal/celula-cell-mal/c1.webp')
for (const folder of ['mal/_', 'mal/local-jovenes', 'sal/local-damas', 'nacional/_', 'mal/celula-cell-mal']) check(Boolean(await denied(photo('dorcas', `${folder}/x.webp`))), `la líder no sube fotos a ${folder}`)
const files = async key => (await as(key, 'select name from storage.objects order by name')).map(r => r.name)
check((await files('dorcas')).join() === 'mal/damas/m1.webp,mal/local-damas/a1.webp', 've solo las fotos de su comité')
check((await files('celula')).join() === 'mal/celula-cell-mal/c1.webp', 'la célula ve solo sus fotos')
check(!(await files('comNac')).some(n => n.includes('local-')), 'el comité nacional no ve las fotos internas de los comités locales')
check((await files('fotos')).length === 2 && (await files('fotos')).every(n => n.includes('/celula-')), 'la cuenta del Drive ve solo fotos de células')
let uploaded = 0
for (let i = 0; i < 90; i++) if (!(await denied(photo('jovenes', `mal/local-jovenes/z${i}.webp`)))) uploaded++
check(uploaded === 80, `tope de fotos por día y persona (${uploaded})`)

console.log('\nEntregas al comité nacional y culto misionero')
const answer = await save('dorcas', 'activityAssignments', 'as-mal', { status: 'Aprobada', description: 'Fue de bendición', localDate: day, photos: ['storage:mal/damas/m1.webp'], activityId: 'nat-2', feedback: 'aprobado por mí', financialData: { reportedOfferingTotal: 800, totalReceived: 800 } })
check(answer.status === 'Enviada' && answer.activityId === 'nat-1' && !answer.feedback && answer.financialData.totalReceived === undefined, 'la líder entrega, pero no puede aprobarse sola ni cambiar el pedido')
check(Boolean(await denied(save('dorcas', 'activityAssignments', 'as-inventada', { description: 'x' }))), 'no puede inventar entregas')
check(Boolean(await denied(save('dorcas', 'activityAssignments', 'as-jov', { description: 'x' }))), 'no puede contestar la entrega de otro comité')
await save('junta', 'events', 'ev-misionero', { name: 'Culto misionero', date: day, activityId: 'nat-1' })
const list = await save('junta', 'attendance', 'lista-mis', { eventId: 'ev-misionero', people: ['p1-mal', 'p1-sal', 'inventada'], visitors: 3 })
check(list.people.join() === 'p1-mal' && list.visitors === 3, 'la junta pasa la lista solo con gente de su iglesia')
const national = await as('comNac', 'select id, collection, committee_key, body from records')
check(national.some(r => r.id === 'as-mal' && r.body.description === 'Fue de bendición') && national.some(r => r.id === 'lista-mis'), 'el comité nacional recibe la entrega y la lista del culto misionero')
check(!national.some(r => ['localActivities', 'localMoney', 'committeeReports'].includes(r.collection)), 'el comité nacional NO ve la actividad interna de los comités locales')
check(Boolean(await denied(as('comNac', `insert into records (id, collection, church_id, committee_key, body) values ('zz','localActivities','mal','damas','{"churchId":"mal","committeeKey":"damas"}')`))), 'ni puede escribir en ella')

console.log('\nJunta y células')
const board = await state('junta')
check(board.some(r => r.collection === 'people' && r.body.surname === 'mal' && r.body.ageGroup === 'Adulto'), 'la junta ve los nombres para pasar lista')
check(!/098000111|Calle 123|1990-05-01|99999|nota privada|mon-dorcas|"sal"/.test(JSON.stringify(board)), 'sin teléfonos, direcciones, nacimientos, diezmos ni dinero de otros comités')
check(board.some(r => r.id === 'act-dorcas-1') && board.some(r => r.id === 'act-jovenes-1') && !board.some(r => r.id === 'act-salto-1'), 'la junta ve las actividades de los comités de su iglesia')
await save('junta', 'people', 'persona-nueva', { name: 'Luis', surname: 'Nuevo', gender: 'Masculino', ageGroup: 'Joven', phone: '091' })
check(Boolean(await denied(save('junta', 'people', 'p1-mal', { name: 'Hackeada' }))), 'la junta puede anotar a alguien nuevo, pero no cambiar fichas de personas')
check(Boolean(await denied(save('junta', 'attendance', 'lista-sal', { eventId: 'ev-sal', people: [] }))), 'no pasa lista de otra iglesia')
await as('pastorMal', `insert into records (id, collection, church_id, body) values ('lista-pastor','attendance','mal','{"id":"lista-pastor","churchId":"mal","eventId":"ev-mal","people":[],"visitors":1}')`)
const merged = await save('junta', 'attendance', 'lista-otra', { eventId: 'ev-mal', people: ['p1-mal'], visitors: 0 })
check(merged.id === 'lista-pastor', 'si el pastor ya había pasado la lista, se corrige esa y no queda repetida')
const report = await save('celula', 'cellReports', 'informe-1', { weekStart: day, weekEnd: day, adults: '8', visitors: '2', children: '3', offering: '450', groupId: 'cell2-mal', photos: ['storage:mal/celula-cell-mal/c1.webp'] })
check(report.groupId === 'cell-mal' && report.name === 'Célula Centro', 'el informe queda en la célula de esa cuenta aunque pida otra')
check((await state('celula')).length === 1, 'la célula ve solo sus informes')

console.log('\nEl pastor')
const pastor = await as('pastorMal', 'select id, collection, body from records')
check(['act-dorcas-1', 'mon-dorcas-1', 'act-jovenes-1', 'informe-1', 'lista-mis', 'as-mal'].every(id => pastor.some(r => r.id === id)), 've al instante todo lo que cargaron en el Portal Local')
check(!pastor.some(r => ['act-salto-1', 'p1-sal', 'tithe-sal'].includes(r.id)), 'y nada de otra iglesia')
await as('pastorMal', `update records set body = body || '{"name":"Visita corregida"}' where id = 'act-dorcas-1'`)
const fixed = (await state('dorcas')).find(r => r.id === 'act-dorcas-1').body
check(fixed.name === 'Visita corregida' && fixed.loadedBy === 'dorcas.maldonado' && fixed.editedBy === 'Pastor Maldonado', 'corrige una actividad y queda anotado quién la cargó y quién la corrigió')
check(Boolean(await denied(as('pastorMal', `insert into records (id, collection, church_id, body) values ('trampa','people','mal','{"churchId":"sal"}')`))), 'nadie guarda en su iglesia una ficha que diga ser de otra')
check(Boolean(await denied(as('pastorMal', `insert into records (id, collection, church_id, committee_key, body) values ('nat-falsa','nationalActivities','mal','damas','{"churchId":"mal"}')`))), 'un pastor no puede publicar actividades nacionales')
await save('dorcas', 'localActivities', 'act-dorcas-1', { ...act, name: 'Otra vez' })
check((await db.query(`select before->>'name' as n from audit where action = 'local_before' and record_id = 'act-dorcas-1' order by id desc limit 1`)).rows[0].n === 'Visita corregida', 'la base guarda cómo estaba antes, por si hay que recuperar')

await db.query(`insert into auth.sessions (user_id) values ('${uid.dorcas}')`)
await as('pastorMal', `select set_account_password('dorcas.maldonado@cuentas.ieanjesus.uy', 'clave-nueva-1')`)
check((await db.query(`select count(*)::int as n from auth.sessions where user_id = '${uid.dorcas}'`)).rows[0].n === 0, 'al cambiar la contraseña se cierra la sesión del celular robado')
// Un pastor le da un rol en su iglesia a la cuenta de otra y después intenta cambiarle la contraseña.
await denied(as('pastorMal', `select assign_membership('secretaria.salto@cuentas.ieanjesus.uy','church','mal','','Secretaría','x')`))
check(Boolean(await denied(as('pastorMal', `select set_account_password('secretaria.salto@cuentas.ieanjesus.uy', 'clavenueva1')`))), 'un pastor no puede quedarse con la secretaría de otra iglesia')
check(Boolean(await denied(as('pastorMal', `select set_account_password('comite.damas@cuentas.ieanjesus.uy', 'clavenueva1')`))), 'ni con la cuenta de un comité nacional')
await as('pastorMal', 'select remove_local_account($1)', [account.dorcas])
check(Boolean(await denied(state('dorcas'))) && Boolean(await denied(save('dorcas', 'localActivities', 'act-dorcas-5', act))), 'al quitarle el acceso queda afuera en el momento, aunque tenga la página abierta')
check((await files('dorcas')).length === 0, 'y tampoco ve más sus fotos')
check(Boolean(await denied(as('pastorSal', 'select remove_local_account($1)', [account.jovenes]))), 'otro pastor no puede quitar cuentas ajenas')

console.log('\nFotos de células al Drive')
const pending = await as('fotos', 'select * from cell_photos_pending()')
check(pending.length === 1 && pending[0].church === 'Congregación mal', 'la cuenta del Drive ve qué fotos faltan copiar')
check((await as('fotos', 'select * from records')).length === 0, 'y no puede leer ningún otro dato')
await as('fotos', 'select cell_photo_moved($1,$2,$3)', [pending[0].record_id, pending[0].photo, 'https://drive.google.com/file/d/abc123/view'])
const moved = (await state('celula'))[0].body
check(moved.photos.length === 0 && moved.drivePhotos[0].includes('drive.google.com') && moved.adults === '8', 'la foto pasa al Drive y los números quedan en el Portal')
check(Boolean(await denied(as('fotos', `select cell_photo_moved('informe-1','x','https://malo.com/x')`))), 'solo acepta enlaces de Google Drive')

console.log('\nSin cuenta o sin permiso')
for (const table of ['records', 'memberships', 'local_accounts']) {
  check(!(await as('nadie', `select * from ${table}`).catch(() => [])).length, `quien solo creó un usuario no ve nada de ${table}`)
  check(!(await as('', `select * from ${table}`, [], 'anon').catch(() => [])).length, `sin iniciar sesión no se ve nada de ${table}`)
}
for (const sql of [`select local_state('${account.junta}')`, 'select * from list_local_accounts()', `select set_account_password('pastor.mal@prueba.uy','clavenueva1')`]) {
  check(Boolean(await denied(as('', sql, [], 'anon'))), `sin iniciar sesión no se puede llamar ${sql.match(/(\w+)\(/)[1]}`)
}
check((await as('nacional', 'select id from records')).length > 20, 'la Administración Nacional sigue viendo todo')
check((await as('secSal', `select id from records where body->>'category' = 'Diezmo'`)).length === 0, 'la secretaría sigue sin ver diezmos')

console.log(failed ? `\n✗ Seguridad: ${failed} problema(s).` : '\n✓ Seguridad: todo cerrado.')
process.exitCode = failed ? 1 : 0
