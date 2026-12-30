# Digitalización IEANJESÚS Uruguay · formulario de Google

Un formulario para que cada hermano o visita cargue sus datos y los de sus hijos. Las respuestas quedan en una hoja de
Google **privada**, llegan solas al Portal, y la Administración Nacional las revisa antes de que entren a Personas.

## Qué pregunta

| Parte | Preguntas |
|---|---|
| Tus datos | ¿A qué iglesia pertenecés? · Nombre · Apellidos · Celular · Fecha de nacimiento · Sexo · Dirección (Ciudad y Barrio) |
| Tu bautismo | ¿Estás bautizado/a? · Año · Fecha exacta si se acuerda |
| Tu familia | Estado civil · Nombre y apellido del esposo/a · ¿Tenés hijos menores de 13 años? |
| Hijo/a 1 a 6 | Nombre y apellidos · Fecha de nacimiento |
| Para terminar | Área en la que te gustaría servir · **Autorización** |

Se pueden cambiar las aclaraciones, pero dejá el texto de las preguntas: el Portal reconoce cada columna por sus palabras.
El formulario se armó a mano. [DigitalizacionFormulario.gs](../drive/DigitalizacionFormulario.gs) sirve de modelo si algún
día hay que crear otro parecido; no hace falta ejecutarlo.

## Conectarlo al Portal (una sola vez)

1. En Supabase → **SQL Editor**, pegá todo [formulario.sql](../app/supabase/formulario.sql) y tocá **Run**. Tiene que ir
   después de `schema.sql`. Abajo aparece **la llave**: copiala, se muestra una sola vez.
2. Abrí la hoja de respuestas → **Extensiones → Apps Script**. Borrá lo que aparece y pegá
   [FormularioAlPortal.gs](../drive/FormularioAlPortal.gs).
3. Arriba de todo reemplazá `PEGAR_LLAVE_DEL_FORMULARIO` por la llave y `PEGAR_CLAVE_PUBLICA` por la clave pública de
   Supabase (**Project Settings → API Keys → anon / publishable**, nunca la `service_role`). Guardá con el disquete.
4. Al lado de «Depurar» elegí **conectar** → **Ejecutar** → aceptá los permisos con la cuenta de la hoja.

Desde ahí, cada respuesta nueva llega sola. La llave solo sirve para dejar respuestas: no puede leer nada del Portal.
Quien contestó que **no** autoriza ni siquiera sale de la hoja. Si se vuelve a pegar `schema.sql`, pegá también `formulario.sql`.

## Mensaje para el grupo de WhatsApp

> 🙏 ¡Dios les bendiga, hermanos! Estamos haciendo la *Digitalización IEANJESÚS Uruguay* para conocernos y acompañarnos mejor.
> Lleva unos 3 minutos. Cada persona de 13 años o más completa el suyo, y los papás anotan a sus hijos ahí mismo.
> Si a algún hermano mayor le cuesta, ¡ayudémoslo a completarlo!
> 👉 [enlace del formulario]

## Pasar las respuestas al Portal

1. Cargá primero las iglesias, desde **Iglesias → Agregar iglesia**, con el mismo nombre o la misma ciudad que en el formulario.
2. Desde la **Administración Nacional**: **Personas → Importar del formulario → Traer las respuestas del formulario**.
   Cada persona va a su iglesia, y si falta cargar alguna el Portal dice cuál.
3. Revisá la lista y tocá **Agregar personas**.

Sin conectar también se puede: en la hoja, **Archivo → Descargar → Valores separados por comas (.csv)**, y se elige ese archivo
en el mismo lugar. Después borralo. No le mandes la hoja entera a cada pastor: tiene los datos de todas las iglesias.

Se puede hacer todas las semanas. El Portal:

- agrega solo a los nuevos, y a los que ya estaban les **completa lo que falta**, sin pisar lo cargado;
- arma las **familias**: une a los esposos y a los hijos;
- pone como **De la iglesia** a los bautizados y como **Visita** a los demás (los hijos, igual que quien los anotó);
- **no importa** a quien no marcó la autorización, y avisa si alguien marcó «Sí» y «No»;
- deja vacía la fecha de nacimiento que no puede ser (por ejemplo, 2026) y avisa para corregirla.

## Cuidar los datos

- No compartas la hoja de respuestas con «cualquier persona con el enlace»: tiene teléfonos, direcciones y datos de niños.
- Que solo la abra la Administración Nacional.
- Guardá las respuestas: son la prueba de que cada uno dio su permiso.
