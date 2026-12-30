/**
 * Manda las respuestas del formulario «Digitalización IEANJESÚS Uruguay» al Portal Nacional.
 *
 * Se pega UNA vez en la hoja de respuestas: Extensiones → Apps Script (ver docs/formulario-google-maldonado.md).
 * Después trabaja solo: cada vez que alguien contesta, y una vez por día por las dudas.
 *
 * La hoja sigue privada. La llave solo sirve para dejar las respuestas: no puede leer nada del Portal.
 * Esta versión, sin llaves, es la que está en GitHub. La que tiene la llave no se comparte.
 */
const PORTAL = {
  SUPABASE_URL: 'https://esowopogkaiabgefiesj.supabase.co',
  CLAVE_PUBLICA: 'PEGAR_CLAVE_PUBLICA',
  LLAVE_FORMULARIO: 'PEGAR_LLAVE_DEL_FORMULARIO'
}

// ▶ Ejecutar UNA vez.
function conectar() {
  const hoja = SpreadsheetApp.getActive()
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'enviar')
    .forEach(t => ScriptApp.deleteTrigger(t))
  enviar()
  ScriptApp.newTrigger('enviar').forSpreadsheet(hoja).onFormSubmit().create()
  ScriptApp.newTrigger('enviar').timeBased().everyDays(1).atHour(5).create()
  Logger.log('Listo. Desde ahora cada respuesta nueva llega sola al Portal.')
}

// ▶ También se puede ejecutar a mano.
function enviar() {
  if (PORTAL.CLAVE_PUBLICA.indexOf('PEGAR') === 0 || PORTAL.LLAVE_FORMULARIO.indexOf('PEGAR') === 0) throw new Error('Faltan las dos claves, arriba de todo.')
  // Manda siempre la hoja entera: si una vez falla, la siguiente se pone al día sola.
  const filas = leerRespuestas(SpreadsheetApp.getActive())
  const respuesta = UrlFetchApp.fetch(PORTAL.SUPABASE_URL + '/rest/v1/rpc/form_push', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: PORTAL.CLAVE_PUBLICA },
    payload: JSON.stringify({ p_token: PORTAL.LLAVE_FORMULARIO, p_rows: filas })
  })
  if (respuesta.getResponseCode() !== 200) throw new Error('El Portal no recibió las respuestas: ' + respuesta.getContentText().slice(0, 200))
  Logger.log('Respuestas enviadas: ' + respuesta.getContentText())
}

function leerRespuestas(libro) {
  const hoja = libro.getSheets().filter(h => h.getFormUrl())[0] || libro.getSheets()[0]
  const zona = libro.getSpreadsheetTimeZone()
  // Las fechas van siempre como AAAA-MM-DD: así no importa si la hoja usa día/mes o mes/día.
  const filas = hoja.getDataRange().getValues().map(fila => fila.map(v =>
    Object.prototype.toString.call(v) === '[object Date]' ? Utilities.formatDate(v, zona, 'yyyy-MM-dd') : String(v == null ? '' : v)))
  // Los datos de quien contestó que no autoriza ni siquiera salen de la hoja.
  const permiso = filas[0].findIndex(t => /acepto|autoriz/i.test(t))
  return filas.filter((fila, i) => i === 0 || (fila.some(Boolean) && !(permiso >= 0 && /^no/i.test(fila[permiso].trim()))))
}
