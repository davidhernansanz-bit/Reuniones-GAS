# GAS Reuniones

CRM para el equipo comercial de GAS. Cada reunión tiene cliente, fecha, comercial, servicio y acuerdos. Una reunión realizada lleva un resultado: seguimiento, venta cerrada, descartada o sin acuerdo. En la ficha del cliente se pueden registrar los correos, propuestas, contratos y notas que ya se han gestionado. Las tareas tienen responsable y fecha límite.

El pipeline agrupa clientes por etapa a partir de sus reuniones. La última reunión realizada marca el resultado. Si todavía no hay una reunión realizada, la agenda determina si el cliente está por agendar o ya tiene una reunión pendiente. El filtro **Requieren atención** localiza tareas para hoy o vencidas, seguimientos sin tarea ni reunión futura y primeras reuniones pendientes cuya fecha pasó. En el formulario de reunión se puede registrar una gestión y asignar el próximo paso en una sola operación. Ambos quedan vinculados a la reunión y visibles también en la ficha del cliente.

En **Resumen**, los resultados por comercial muestran reuniones realizadas, ventas y su proporción durante los últimos 7, 30 o 90 días. En **Tareas**, los filtros **Hoy** y **Vencidas** ayudan a priorizar los seguimientos por responsable.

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

1. Crea un proyecto de Supabase para el equipo y ejecuta [supabase/schema.sql](supabase/schema.sql) y después [supabase/002_meeting_workflow.sql](supabase/002_meeting_workflow.sql) en el editor SQL. Si ya ejecutaste el esquema inicial, aplica solo la segunda migración. Cada archivo se aplica una sola vez.
2. Configura la autenticación por correo según [Acceso con correo corporativo](#acceso-con-correo-corporativo).
3. Importa el repositorio en Vercel como proyecto Vite. El directorio raíz debe contener `package.json`. En las variables de Vercel configura `VITE_GAS_MODE=team`, `VITE_SUPABASE_URL` con la URL del proyecto y `VITE_SUPABASE_PUBLISHABLE_KEY` con su clave publicable. Estas variables se leen en la compilación. Usa únicamente la clave publicable en el frontend. Para probar la conexión en local puedes guardar las mismas variables en un `.env.local`.
4. Despliega y comprueba con una cuenta del equipo que puede guardar una reunión y que otra cuenta del equipo puede verla. Puedes desplegar una demo pública omitiendo las tres variables. La demo y el equipo tienen almacenes distintos.

Si dispones de otra base con reuniones reales, adapta su importación al esquema antes del primer uso. Los elementos principales son `members`, `companies`, `meetings`, `tasks` y `actions`.

## Acceso con correo corporativo

El equipo puede solicitar un enlace con su dirección `@gascoolcalling.com`. Una vez verificado el correo, puede crear o cambiar su contraseña, o acceder con el propio enlace. Las plantillas que usan códigos siguen siendo compatibles.

1. En **Authentication → Sign In / Providers**, habilita **Email**, **Allow new users to sign up** y **Confirm email**. Mantén desactivados los proveedores de teléfono y OAuth si el proyecto solo se usa para la app.
2. En **Authentication → URL Configuration**, configura **Site URL** como `https://reuniones-gas.vercel.app` y añade `https://reuniones-gas.vercel.app/` en **Redirect URLs**. Para otro despliegue, usa su dominio de producción.
3. En **Authentication → Emails → Templates**, comprueba que **Magic Link** y **Confirm signup** incluyan el enlace `{{ .ConfirmationURL }}`. Las plantillas predeterminadas de Supabase ya lo incluyen. También son válidas las plantillas con `{{ .Token }}`.
4. Configura el SMTP del equipo en **Authentication → Emails** si el servicio de correo incluido de Supabase no puede entregar a los comerciales. Su servicio incluido limita los destinatarios a miembros del equipo del proyecto Supabase.
5. Con el código nuevo desplegado, aplica [supabase/004_corporate_email_access.sql](supabase/004_corporate_email_access.sql) si todavía no lo has ejecutado, y después [supabase/005_corporate_email_link.sql](supabase/005_corporate_email_link.sql). Ejecuta cada migración una sola vez. La migración 004 protege las altas de Supabase. La 005 habilita el acceso con contraseña tras la activación por correo.
6. Solicita un enlace nuevo, ábrelo desde tu correo y crea tu contraseña. Después, cierra sesión y comprueba que el mismo correo y contraseña permiten volver a entrar. Si un enlace anterior apuntaba a otra dirección, solicita uno nuevo tras corregir **Site URL** y **Redirect URLs**.

La primera verificación crea automáticamente la ficha comercial o conserva la existente. Las cuentas anteriores mantienen su historial. En el espacio corporativo, para acceder con contraseña hay que habilitarla desde una sesión verificada por correo. Para revocar el acceso de un comercial, bloquea su usuario en **Authentication → Users**.

Si aparece **Verifica el acceso**, pulsa **Enviar enlace de acceso** para recuperar la sesión desde esa pantalla. Si la sesión pertenece a otro dominio, pulsa **Usar otro correo**. Si ya puedes entrar al CRM y quieres crear o actualizar la contraseña, abre **Tu cuenta → Crear o cambiar contraseña**.

## Notas de voz

En **Resumen** se muestran primero las reuniones pendientes. El botón **Audio** abre la nota de voz de esa reunión. También aparece al crear o editar una reunión. Graba con el micrófono o adjunta un archivo de hasta 90 segundos. **Procesar y guardar** transcribe, clasifica y registra en una operación el resultado, los acuerdos, la tarea principal y la gestión realizada, cuando estén claras. Si la fecha del próximo paso o el resultado son ambiguos, completa el borrador y guárdalo desde el formulario. La ficha de la reunión conserva la última transcripción. El CRM no almacena el archivo de audio.

Para activar la función en Vercel:

1. Configura el espacio de equipo con Supabase como se indica arriba. Ejecuta también [supabase/003_meeting_voice.sql](supabase/003_meeting_voice.sql), una vez después de la migración 002.
2. En **Settings → Environment Variables** del proyecto de Vercel, añade `OPENROUTER_API_KEY` como secreto de servidor y vuelve a desplegar. La clave nunca se incluye en el frontend. La función usa `deepseek/deepseek-v4.1-flash-1214` para clasificar y `google/gemini-2.5-flash` para transcribir. Si necesitas cambiar el modelo de audio, configura `OPENROUTER_TRANSCRIPTION_MODEL` con un modelo que acepte WAV en OpenRouter.
3. Entra con una cuenta del equipo y prueba la función desde una reunión pendiente. Asegúrate de que la cuenta de OpenRouter tiene acceso a ambos modelos y crédito suficiente. El audio se envía al proveedor de transcripción y la transcripción se envía a DeepSeek. Cada comercial puede procesar hasta 20 notas por día (UTC).

Las cuentas de la demo pública pueden seguir editando reuniones a mano. El micrófono del navegador necesita HTTPS o localhost. Para probar también el endpoint en desarrollo, ejecuta la app con Vercel CLI (`vercel dev`) y las variables de servidor configuradas.
