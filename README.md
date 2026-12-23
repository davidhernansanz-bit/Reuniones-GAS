# GAS Reuniones

CRM del equipo comercial de GAS. Cada reunión tiene cliente, fecha, comercial, servicio y acuerdos. Puedes añadir varias tareas con fecha y responsable y registrar solo las gestiones que hayas realizado.

## Actualización desde la versión 010

Ejecuta una sola vez [011_sales_reporting.sql](supabase/011_sales_reporting.sql) en el editor SQL de Supabase después de la 010. Recarga la aplicación cuando termine. No hacen falta variables nuevas.

- En **Tu cuenta**, cada persona edita su nombre y su tipo de cuenta. La migración identifica a Alberto y David como managers y a Fernando y Manuel como socios a partir del nombre y del usuario del correo. Comprueba los perfiles tras la actualización, especialmente si tienen alias. La etiqueta sirve para informes y no cambia permisos. Las reuniones anteriores muestran el perfil actual.
- En **Clientes**, el propietario se puede cambiar en **Editar cliente**. Se inicializa con el comercial principal de la última reunión realizada o, en su defecto, de la última cita sin cancelar. Si se crea un cliente al registrar la reunión, se asigna al comercial principal. La fuente del lead pertenece al cliente y puede ser Cool Calling, Ads o Web.
- En **Nueva reunión**, busca empresa o contacto o pulsa **Crear cliente**. Elige un comercial principal y añade participantes en **Otros comerciales**. El principal recibe las tareas sin responsable explícito. En el resumen individual, una reunión compartida cuenta para cada participante.
- La fecha de decisión y la propuesta pertenecen a la reunión. Para **B2B Upfront**, registra importe total y número de reuniones. Para **B2B Variable**, indica el precio por reunión y, si procede, el objetivo. Para **B2C**, registra solo el precio por reunión. La fecha de **Toma de requisitos** se guarda en la empresa y puede indicarse al cerrar la venta o desde la ficha del cliente tras la firma.

## Informes de Excel

En **Reuniones**, filtra por cualquier participante, resultado, fuente y periodo. En **Clientes**, filtra por propietario y estado para obtener una fila por empresa. La última reunión excluye ausencias y cancelaciones. La ficha muestra la última propuesta y la última fecha de decisión registradas en citas sin cancelar.

Usa **Filtrar por** para elegir la fecha de reunión, decisión o toma de requisitos. Los dos extremos del intervalo están incluidos. Seleccionar decisión o toma de requisitos muestra solo registros con esa fecha. Para ver una sola toma de requisitos por empresa utiliza **Clientes**.

**Exportar Excel** descarga un archivo XLSX con la selección actual y dos hojas de gestiones y tareas vinculadas. Desde Clientes se incluyen también las gestiones y tareas sin reunión. Desde Reuniones, una cita compartida ocupa una sola fila con los nombres y los tipos de cuenta. El importe total y el precio unitario aparecen en columnas separadas. El archivo se genera en el navegador.

## Flujo comercial

En el pipeline, **Activo** muestra **Agendada**, **Seguimiento** (negociación activa), **Venta provisional** (oferta aceptada, pendiente de firma) y **Venta cerrada** (contrato firmado). Enviar el contrato final no implica que esté firmado. Las ventas provisionales y las ausencias no cuentan como ventas en los informes.

**Completo** incorpora **Retomar más adelante**, **Descartada** y **No presentado**. Muestra una tarjeta por cliente con reuniones, según sus últimas citas. Incluye las empresas que solo tienen citas canceladas. Abre la ficha para ver el historial completo o filtra por resultado en Reuniones. Una nueva cita posterior reactiva la oportunidad. Las ausencias pueden reagendarse sin borrar la cita original y se excluyen del recuento de reuniones realizadas. Se conserva «Sin acuerdo» en el historial anterior.

En Clientes, la lista de documentación se calcula a partir de los envíos de propuesta, borrador y contrato final. Marcar o desmarcar registra el cambio en el historial. Los contratos antiguos sin versión permanecen sin clasificar. Al completar una tarea de envío reconocida por su título, selecciona qué documentos registrar. Si falta uno, puedes marcar solo los enviados desde la ficha y dejar la tarea abierta.

En **Tareas**, Pendientes agrupa hoy y días anteriores, Próximas contiene las futuras y Completadas permite reabrirlas. En **Resumen** puedes consultar la conversión por comercial durante los últimos 7, 30 o 90 días.

## Actualización desde la versión 006

Ejecuta una vez [007_sales_workflow.sql](supabase/007_sales_workflow.sql) en el editor SQL de Supabase antes de usar los nuevos resultados, la documentación y el guardado múltiple. Requiere las migraciones anteriores, incluida la 003. El archivo conserva los registros y las funciones de guardado anteriores. No hacen falta nuevas claves.

## Actualización desde la versión 008

Ejecuta una sola vez [009_client_management.sql](supabase/009_client_management.sql) en el editor SQL de Supabase después de la 008. Los clientes existentes siguen activos. No hacen falta nuevas variables.

- **Archivar cliente** en la ficha conserva el historial y los informes. Oculta las citas y tareas pendientes de la agenda para el equipo. Para recuperarlas, abre **Archivados** en Clientes o Pipeline y pulsa **Restaurar cliente**.
- **Eliminar cliente** pide escribir el nombre exacto de la empresa. Cualquier miembro del equipo puede eliminar definitivamente la ficha, reuniones, transcripciones, tareas y acciones para todos. Hay que esperar a que acaben las grabaciones y su limpieza en Storage.

## Desarrollo

Requiere Node.js 22.12 o posterior en la rama 22, o Node.js 24.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

La demo usa datos ficticios y conserva sus cambios en el navegador. El contador HTML de referencia solo guardaba un total acumulado y un objetivo. Esos valores no contienen reuniones individuales que se puedan migrar.

## Espacio compartido en Vercel

1. Crea un proyecto de Supabase para el equipo y ejecuta [supabase/schema.sql](supabase/schema.sql) y los archivos de supabase del 002 al 011 en orden en el editor SQL. Aplica cada archivo una sola vez.
2. Configura la autenticación por correo según [Acceso con correo corporativo](#acceso-con-correo-corporativo).
3. Importa el repositorio en Vercel como proyecto Vite. El directorio raíz debe contener `package.json`. En las variables de Vercel configura `VITE_GAS_MODE=team`, `VITE_SUPABASE_URL` con la URL del proyecto y `VITE_SUPABASE_PUBLISHABLE_KEY` con su clave publicable. Estas variables se leen en la compilación. Usa únicamente la clave publicable en el frontend. Para probar la conexión en local puedes guardar las mismas variables en un `.env.local`.
4. Despliega y comprueba con una cuenta del equipo que puede guardar una reunión y que otra cuenta del equipo puede verla. Puedes desplegar una demo pública omitiendo las tres variables. La demo y el equipo tienen almacenes distintos.

Si dispones de otra base con reuniones reales, adapta su importación al esquema antes del primer uso. Los elementos principales son `members`, `companies`, `meetings`, `tasks` y `actions`.

## Acceso con correo corporativo

Si ya has aplicado la 009, ejecuta [010_corporate_domains.sql](supabase/010_corporate_domains.sql) en el editor SQL de Supabase. Se conservan las cuentas y fichas existentes.

El equipo entra con una cuenta `@gascoolcalling.com` o `@aszendit.com` confirmada por Supabase. Solo se admiten esos dos dominios exactos, sin subdominios. Ambos comparten el mismo CRM y los mismos permisos. Si todavía no tiene cuenta, puede crearla con una contraseña en la pantalla de acceso y confirmar el correo de Supabase una vez. Al entrar se crea automáticamente su ficha comercial o se conserva la existente.

1. En **Authentication → Sign In / Providers**, habilita **Email**, **Allow new users to sign up** y **Confirm email**. La confirmación de correo de Supabase es la que protege el acceso al CRM.
2. En **Authentication → URL Configuration**, configura **Site URL** como `https://reuniones-gas.vercel.app` y añade `https://reuniones-gas.vercel.app/` en **Redirect URLs**. Para otro despliegue, usa su dominio de producción.
3. En **Authentication → Emails → Templates**, comprueba que **Confirm signup** incluya `{{ .ConfirmationURL }}`. La plantilla predeterminada ya lo incluye. Usa el SMTP del equipo si el servicio incluido de Supabase no puede entregar a los comerciales.
4. Si el proyecto ya tiene las migraciones 004 y 005, aplica [supabase/006_use_supabase_email_confirmation.sql](supabase/006_use_supabase_email_confirmation.sql) una sola vez. En una instalación nueva, ejecuta [004](supabase/004_corporate_email_access.sql), [005](supabase/005_corporate_email_link.sql) y [006](supabase/006_use_supabase_email_confirmation.sql) en orden después del esquema inicial y las migraciones 002 y 003. Termina con las migraciones 007 a 011 en orden.
5. Con el código nuevo desplegado, comprueba el inicio de sesión con un correo confirmado. Un correo sin confirmar recibe el aviso para revisar el mensaje de Supabase.

Las sesiones corporativas confirmadas y las fichas anteriores tienen acceso directo tras la migración 006. Un miembro con sesión abierta puede configurar su contraseña desde **Tu cuenta → Crear o cambiar contraseña**. Para revocar el acceso conservando el historial, bloquea su usuario en **Authentication → Users**.

## Notas de voz

En **Resumen** se muestran primero las reuniones pendientes. El botón **Audio** abre la nota de voz de esa reunión. También aparece al crear o editar una reunión. Graba con el micrófono o adjunta hasta 10 minutos (65 MB de entrada). El navegador convierte el audio a MP3 mono de 32 kb/s en segundo plano para que la petición quepa en Vercel. **Procesar y guardar** guarda automáticamente el resultado, acuerdos, transcripción, tareas y envíos vinculados. Luego puedes editarlos. Ante un resultado incierto, una firma sin evidencia, una fecha de reunión futura o un fallo de clasificación, revisa el formulario. La reunión conserva la última transcripción. El CRM no almacena el archivo de audio.

Las fechas relativas parten de la fecha local al iniciar el procesamiento. Un mes sin día genera un recordatorio interno el primer lunes a viernes de ese mes (sin festivos configurados). Sin plazo se crea un recordatorio para hoy. Estos recordatorios se etiquetan en los detalles de la tarea.

Para activar la función en Vercel:

1. Configura el espacio de equipo con Supabase como se indica arriba.
2. En **Settings → Environment Variables** del proyecto de Vercel, configura `DEEPGRAM_API_KEY` y `OPENROUTER_API_KEY` como secretos de servidor para **Production** y vuelve a desplegar. Son las claves completas de cada servicio.
3. Entra con una cuenta del equipo y prueba la función desde una reunión pendiente. El servidor envía el MP3 a Deepgram en `/v1/listen?smart_format=true&language=es&model=nova-3`. OpenRouter recibe texto con la transcripción, fechas, empresa, contacto, servicio, comercial, notas de la cita, extractos de hasta tres reuniones anteriores, hasta veinte tareas abiertas y tipos de documentos enviados. Se solicita razonamiento alto a `deepseek/deepseek-v4.1-flash-1214`. Cada comercial puede procesar hasta 20 notas por día (UTC).

Las cuentas de la demo pública pueden seguir editando reuniones a mano. El micrófono del navegador necesita HTTPS o localhost. Para probar también el endpoint en desarrollo, ejecuta la app con Vercel CLI (`vercel dev`) y las variables de servidor configuradas.

## Reuniones completas en segundo plano

1. Si ya está aplicada la 007, ejecuta una sola vez [008_recordings.sql](supabase/008_recordings.sql) desde el editor SQL de Supabase. Requiere Storage, pg_net y pg_cron. Crea el bucket privado `meeting-audio`, la tabla `recording_jobs`, sus permisos y la tarea de recuperación. Para otros dominios, cambia la URL del worker en el SQL antes de ejecutarlo. En GAS se usa el dominio de producción `https://reuniones-gas.vercel.app`.
2. En Vercel, añade **SUPABASE_SERVICE_ROLE_KEY** en Production como secreto del servidor del mismo proyecto de Supabase. Usa una clave secreta de **Project Settings → API Keys** de Supabase (`sb_secret_…` o la antigua `service_role`). Si la integración ya proporciona `SUPABASE_SECRET_KEY`, también se acepta en ausencia de `SUPABASE_SERVICE_ROLE_KEY`. Nunca la prefijes con VITE_, ni la pegues en el código o en el navegador. Conserva las variables de las notas rápidas. Despliega de nuevo y comprueba que la ruta de producción `/api/recording-worker` es accesible para pg_net. Abre [el diagnóstico de grabaciones](https://reuniones-gas.vercel.app/api/recording-worker). Una respuesta `{"ready":true}` confirma que las variables están presentes y el servidor puede consultar la tabla de trabajos con permisos de servidor. La comprobación no lee reuniones ni valida el saldo de los proveedores o la ejecución de pg_net.
3. En una reunión, pulsa **Subir reunión** o abre **Reunión completa** al crearla o editarla. Selecciona un archivo y pulsa **Guardar y procesar**. Si ya tienes un audio en Nota de voz rápida, puedes elegir otro archivo o pulsar **Usar audio de la nota**. Al pulsar **Quitar** recuperas la nota pendiente. El CRM guarda la ficha antes de iniciar la carga. Si falla la subida, vuelve a abrir esa ficha. Puedes seguir usando la aplicación. Mantén la pestaña abierta hasta ver **Subida completa**. Después puedes cerrarla. El procesamiento continúa sin sesión de navegador.
4. Abre la ficha para consultar el avance y las transcripciones por fecha de carga. La grabación y la nota rápida tienen historiales de texto separados. Las fechas relativas de una conversación completa se calculan respecto al día de la reunión. La IA guarda el resultado, acuerdos, tareas y envíos. Ante un resultado incierto o un conflicto con una edición reciente, abre **Revisar cambios**. Si solo falla el análisis, queda disponible la transcripción.

El indicador global estima el progreso por fases. La subida representa hasta el 30 % según la duración de audio transferida y los bytes de la parte actual. La transcripción avanza hasta el 80 % por partes terminadas. En grabaciones largas, el análisis avanza hasta el 95 % según el texto resumido. Al guardar el resultado o dejarlo listo para revisión llega al 100 %. Puede mantenerse estable durante una petición al proveedor. El porcentaje no predice el tiempo restante.

El navegador lee por bloques la pista principal de audio (AAC, MP3, Opus, Vorbis o PCM compatible) de archivos como MP4, MOV, WebM, MKV, M4A, MP3, WAV u OGG. No se suben imágenes. Máximo de 3 horas y 160 partes. Se necesita espacio libre en Storage para la pista de audio. Los archivos WAV sin comprimir pueden superar la cuota del proyecto. Cada parte ocupa hasta 30 MB y dura unos 20 minutos como máximo. Cada reunión consume una unidad del límite compartido de 20 grabaciones diarias por usuario.

Postgres despacha cada paso al servidor con un identificador de un solo uso. Deepgram recibe solo audio. Las voces se numeran dentro de cada parte y los números pueden cambiar entre partes. DeepSeek recibe texto y el contexto comercial descrito arriba. Para textos de más de 120 000 caracteres se generan extractos cronológicos antes de la síntesis final. La transcripción completa se conserva en Supabase y solo se descarga al abrirla.

Al terminar o fallar se programa el borrado del audio mediante la API de Storage. Las subidas interrumpidas se pueden cancelar desde la ficha o caducan a las tres horas. La tarea `gas-recording-recovery` recupera trabajos interrumpidos y reintenta limpiezas. Si el servidor está caído, la limpieza espera a que vuelva a estar disponible. Para diagnosticar, revisa los estados, `attempts` y `wake_at` de `recording_jobs`, la ejecución de Cron y los logs de la función en Vercel. No compartas tickets, claves ni transcripciones en los logs.
