// DIGITALIZACIÓN IEANJESÚS URUGUAY · crea el formulario de Google solo, con todas las preguntas y la hoja de respuestas.
//
// Cómo se usa (una sola vez, con la cuenta de Google de la iglesia):
//   1. Entrá a https://script.google.com y tocá "Nuevo proyecto".
//   2. Borrá lo que aparece, pegá TODO este archivo y tocá el disquete (Guardar).
//   3. Arriba, elegí la función "crearFormulario" y tocá "Ejecutar". Google pide permiso: aceptá.
//   4. Abajo, en "Registro de ejecución", aparecen el enlace para mandar por WhatsApp y el de la hoja.
//
// Las respuestas se pasan al Portal con Personas → Importar del formulario. El Portal reconoce cada
// columna por el texto de la pregunta: si cambiás alguna, dejá las palabras principales.
//
// La hoja de respuestas tiene teléfonos y datos de niños: NO la compartas con "cualquier persona con el
// enlace". Para importar, descargala como CSV.

var NOMBRE = 'Digitalización IEANJESÚS Uruguay'
// Todas las iglesias y lugares de predicación, uno por renglón, como se llaman en el Portal.
var IGLESIAS = [
  'Artigas',
  'Salto',
  'Tacuarembó',
  'Aceguá',
  'Melo',
  'Treinta y Tres',
  'La Paz',
  'Curva de Maroñas',
  'Montevideo El Cerro',
  'Maldonado I'
]
var AREAS = ['Escuela Dominical', 'Jóvenes', 'Damas Dorcas', 'Caballeros', 'Obra Social', 'Misiones', 'Música', 'Comunicaciones']
var HIJOS = 8
var PRIVACIDAD = 'https://ieanjesusuy.github.io/portal-ieanjesus/privacidad.html'

function crearFormulario() {
  if (!IGLESIAS.length) throw new Error('Falta la lista de iglesias, arriba, en IGLESIAS.')
  var form = FormApp.create(NOMBRE)
  form.setDescription('¡Dios te bendiga! Queremos conocerte y acompañarte mejor. Lleva unos 3 minutos.\n\n' +
    'Cada persona de 18 años o más completa el suyo. Si tenés hijos menores de 18 años, anotalos a todos acá mismo.')
  form.setCollectEmail(false)
  form.setLimitOneResponsePerUser(false)
  form.setAllowResponseEdits(false)
  form.setShowLinkToRespondAgain(true)
  form.setProgressBar(true)
  form.setConfirmationMessage('¡Gracias! Ya tenemos tus datos. Si en tu casa hay otra persona de 18 años o más, puede completar el suyo desde el mismo enlace. Dios te bendiga.')

  // 1 · Tus datos
  form.addSectionHeaderItem().setTitle('Tus datos')
  form.addListItem().setTitle('¿A qué iglesia pertenecés?').setChoiceValues(IGLESIAS).setRequired(true)
  form.addTextItem().setTitle('Nombre').setRequired(true)
  form.addTextItem().setTitle('Apellidos').setRequired(true)
  form.addTextItem().setTitle('Celular').setHelpText('Ej. 099 123 456. Si no tenés, dejalo vacío.')
  form.addDateItem().setTitle('Fecha de nacimiento').setHelpText('Fijate bien en el año.').setRequired(true)
  form.addMultipleChoiceItem().setTitle('Sexo').setChoiceValues(['Hombre', 'Mujer']).setRequired(true)
  form.addTextItem().setTitle('Barrio').setRequired(true)
  form.addTextItem().setTitle('Dirección').setHelpText('Opcional. Calle y número, por si te queremos visitar.')
  var bautizado = form.addMultipleChoiceItem().setTitle('¿Estás bautizado/a?').setRequired(true)

  // 2 · Bautismo (solo quien contestó que sí)
  var paginaBautismo = form.addPageBreakItem().setTitle('Tu bautismo')
  form.addTextItem().setTitle('¿En qué año te bautizaste?').setHelpText('Más o menos está bien. Ej. 2010')
    .setValidation(FormApp.createTextValidation().setHelpText('Escribí solo el año, con cuatro números.').requireNumberBetween(1930, new Date().getFullYear()).build())
  form.addDateItem().setTitle('Si te acordás, ¿cuál fue la fecha exacta de tu bautismo?')

  // 3 · Familia
  var paginaFamilia = form.addPageBreakItem().setTitle('Tu familia')
  form.addMultipleChoiceItem().setTitle('Estado civil').setChoiceValues(['Soltero/a', 'Casado/a', 'En pareja', 'Divorciado/a', 'Viudo/a'])
  form.addTextItem().setTitle('Nombre y apellido de tu esposo/a')
    .setHelpText('Solo si también viene a la iglesia. Sirve para unirlos como familia; tiene que completar su propio formulario.')
  var tieneHijos = form.addMultipleChoiceItem().setTitle('¿Tenés hijos menores de 18 años?')
    .setHelpText('Si tenés, en la próxima parte los anotás a todos, uno por uno.').setRequired(true)

  // 4 · Hijos: una página para cada uno, y al final pregunta si hay otro. Así todo puede ser obligatorio.
  var paginasHijos = [], otroHijo = []
  for (var i = 1; i <= HIJOS; i++) {
    paginasHijos.push(form.addPageBreakItem().setTitle('Hijo/a ' + i))
    form.addTextItem().setTitle('Hijo/a ' + i + ': nombre').setRequired(true)
    form.addTextItem().setTitle('Hijo/a ' + i + ': apellidos').setRequired(true)
    form.addDateItem().setTitle('Hijo/a ' + i + ': fecha de nacimiento').setHelpText('Fijate bien en el año.').setRequired(true)
    form.addMultipleChoiceItem().setTitle('Hijo/a ' + i + ': sexo').setChoiceValues(['Varón', 'Mujer']).setRequired(true)
    form.addMultipleChoiceItem().setTitle('Hijo/a ' + i + ': ¿ya llenó este formulario o ya lo anotó otra persona?')
      .setHelpText('Por ejemplo, si ya lo anotó el papá o la mamá. Es para no repetirlo.').setChoiceValues(['No', 'Sí']).setRequired(true)
    if (i < HIJOS) otroHijo.push(form.addMultipleChoiceItem().setTitle('Además de tu hijo/a ' + i + ', ¿tenés otro menor de 18 años para anotar?').setRequired(true))
  }

  // 5 · Servicio y autorización
  var paginaFinal = form.addPageBreakItem().setTitle('Para terminar')
  form.addCheckboxItem().setTitle('Área en la que te gustaría servir').setHelpText('Podés marcar más de una.').setChoiceValues(AREAS)
  form.addCheckboxItem().setTitle('Autorización')
    .setHelpText('La iglesia usa estos datos solo para acompañarte, contactarte y organizar sus actividades. No se publican ni se venden. ' +
      'Podés pedir verlos, corregirlos o borrarlos cuando quieras hablando con tu pastor. Más información: ' + PRIVACIDAD)
    .setChoiceValues(['Acepto que la iglesia guarde mis datos y los de mis hijos menores que anoté, para contactarnos y acompañarnos'])
    .setRequired(true)

  // Quien contesta "No" se saltea esa parte.
  bautizado.setChoices([bautizado.createChoice('Sí', paginaBautismo), bautizado.createChoice('No', paginaFamilia)])
  tieneHijos.setChoices([tieneHijos.createChoice('Sí', paginasHijos[0]), tieneHijos.createChoice('No', paginaFinal)])
  otroHijo.forEach(function (p, n) { p.setChoices([p.createChoice('Sí', paginasHijos[n + 1]), p.createChoice('No', paginaFinal)]) })

  // La hoja donde caen las respuestas, con las fechas como se escriben en Uruguay.
  var hoja = SpreadsheetApp.create('Respuestas · ' + NOMBRE)
  try { hoja.setSpreadsheetLocale('es_UY') } catch (e) { hoja.setSpreadsheetLocale('es_ES') }
  hoja.setSpreadsheetTimeZone('America/Montevideo')
  form.setDestination(FormApp.DestinationType.SPREADSHEET, hoja.getId())

  // En las cuentas nuevas el formulario nace sin publicar.
  if (form.supportsAdvancedResponderPermissions && form.supportsAdvancedResponderPermissions()) form.setPublished(true)

  Logger.log('LISTO. Enlace para mandar por WhatsApp:\n' + form.getPublishedUrl())
  Logger.log('Para cambiar las preguntas:\n' + form.getEditUrl())
  Logger.log('Hoja de respuestas (no la compartas):\n' + hoja.getUrl())
}
