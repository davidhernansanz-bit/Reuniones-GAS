# GAS Reuniones

CRM para el equipo comercial de GAS. Cada reunión tiene cliente, fecha, comercial, servicio y acuerdos. Una reunión realizada lleva un resultado: seguimiento, venta cerrada, descartada o sin acuerdo. En la ficha del cliente se pueden registrar los correos, propuestas, contratos y notas que ya se han gestionado. Las tareas tienen responsable y fecha límite.

El pipeline agrupa clientes por etapa a partir de sus reuniones. La última reunión realizada marca el resultado. Si todavía no hay una reunión realizada, la agenda determina si el cliente está por agendar o ya tiene una reunión pendiente. El filtro **Requieren atención** localiza tareas para hoy o vencidas, seguimientos sin tarea ni reunión futura y primeras reuniones pendientes cuya fecha pasó. En el formulario de reunión se puede registrar una gestión y asignar el próximo paso en una sola operación. Ambos quedan vinculados a la reunión y visibles también en la ficha del cliente.

En **Resumen**, los resultados por comercial muestran reuniones realizadas, ventas y su proporción durante los últimos 7, 30 o 90 días. En **Tareas**, los filtros **Hoy** y **Vencidas** ayudan a priorizar los seguimientos por responsable.

## Desarrollo

Requiere Node.js 22.12 o posterior en la rama 22, o Node.js 24.

```sh
npm ci
npm run dev
npm run build
npm run preview
```

La demo usa datos ficticios y conserva sus cambios en el navegador. El contador HTML de referencia solo guardaba un total acumulado y un objetivo. Esos valores no contienen reuniones individuales que se puedan migrar.

## Espacio compartido en Vercel

1. Crea un proyecto de Supabase para el equipo y ejecuta [supabase/schema.sql](supabase/schema.sql) y después [supabase/002_meeting_workflow.sql](supabase/002_meeting_workflow.sql) en el editor SQL. Si ya ejecutaste el esquema inicial, aplica solo la segunda migración. Cada archivo se aplica una sola vez.
2. En **Authentication → Users**, crea las cuentas del equipo con correo confirmado y contraseña. Desactiva el registro público. El administrador gestiona las altas y el acceso.
3. Vincula cada usuario de Auth a su ficha comercial. Repite el siguiente ejemplo con el correo, nombre y color de cada persona.

   ```sql
   insert into public.members (user_id, name, color)
   select id, 'David Hernán', 'rose'
   from auth.users
   where lower(email) = lower('david@example.com');
   ```

   Los comerciales vinculados comparten el mismo espacio y pueden editar sus registros. Los filtros por comercial organizan el trabajo. Para retirar el acceso de una persona conservando el historial, desvincula su cuenta con `update public.members set user_id = null where user_id = '<uuid de Auth>';`.

4. Importa el repositorio en Vercel como proyecto Vite. El directorio raíz debe contener `package.json`. En las variables de Vercel configura `VITE_GAS_MODE=team`, `VITE_SUPABASE_URL` con la URL del proyecto y `VITE_SUPABASE_PUBLISHABLE_KEY` con su clave publicable. Estas variables se leen en la compilación. Usa únicamente la clave publicable en el frontend. Para probar la conexión en local puedes guardar las mismas variables en un `.env.local`.
5. Despliega y comprueba con una cuenta del equipo que puede guardar una reunión y que otra cuenta del equipo puede verla. Puedes desplegar una demo pública omitiendo las tres variables. La demo y el equipo tienen almacenes distintos.

Si dispones de otra base con reuniones reales, adapta su importación al esquema antes del primer uso. Los elementos principales son `members`, `companies`, `meetings`, `tasks` y `actions`.
