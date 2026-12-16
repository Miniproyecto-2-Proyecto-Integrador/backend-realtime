# Backend Realtime

Servicio Socket.IO del Mini Proyecto 2. Usa el mismo proyecto Firebase que
Backend API. GET / comprueba que el proceso esté disponible.

## Configuración

Configura FIREBASE_PROJECT_ID, GOOGLE_APPLICATION_CREDENTIALS y CLIENT_ORIGINS
según .env.example. CLIENT_ORIGINS admite una lista de orígenes separados por
comas. PORT vale 3001 por defecto. En Render, monta la credencial como Secret
File y apunta GOOGLE_APPLICATION_CREDENTIALS a su ruta. La identidad de servicio
necesita acceso a Firestore y permiso para consultar usuarios de Firebase Auth
para comprobar la revocación de sesiones.

Para desarrollo, ejecuta npm ci y npm run dev. Para levantar Realtime en
contenedor, ejecuta docker compose up --build. Los cambios del sprint se publican
desde el Dockerfile tras integrar el PR.

Audio y video usan la configuración ICE de Realtime. `.env.example` deja AV
desactivado por defecto. Consulta [TS-03](docs/TS-03.md) para habilitar STUN o
TURN, clasificar las credenciales y verificar una ruta retransmitida.

## Contrato de Socket.IO

El cliente conecta enviando el ID token de Firebase en auth.token. Un token
ausente, inválido, revocado o expirado recibe connect_error.

| Evento | Entrada | Resultado |
| --- | --- | --- |
| sala:unir | ID de sala | Confirma ingreso y devuelve nombre y rol |
| sala:salir | ID de sala | Confirma la salida |
| sala:actualizar | { id, nombre } | El propietario cambia el nombre |
| sala:eliminar | ID de sala | El propietario elimina sala y chat |
| chat:enviar | { id, texto } | Persiste el mensaje y lo entrega al resto de la sala |

Los eventos aceptan un callback que recibe { ok, data?, error? }. El servidor
emite `sala:presencia` con `id`, `cantidad`, `participantes` y `cambio` opcional,
`sala:actualizada`, `sala:eliminada` y `chat:mensaje`. Consulta
[TS-03](docs/TS-03.md) para el contrato AV y la correlación por `participanteId`.

Las salas se crean y se listan por REST en /api/salas. Firestore almacena las
salas en rooms y el chat en rooms/{id}/messages. Una sala en eliminación
rechaza nuevas entradas y mensajes. El borrado de cuenta quita las salas
propias y, en salas ajenas, conserva el texto y sustituye el autor por
«Cuenta eliminada», eliminando el UID de los documentos de mensaje.

## Docker Compose para los tres servicios

Ubica `frontend`, `backend-api` y el worktree de Realtime en el mismo
directorio. Ejecuta Compose desde el worktree que contiene TS-03. Lee las
[instrucciones de Docker y Swagger](docs/DOCKER.md) para preparar los archivos
privados, elegir puertos libres, validar el modelo sin imprimir secretos y
retirar solo los contenedores del proyecto de prueba.

Compatibilidad TS-02 / US-06: los eventos aceptan IDs nuevos de 8 caracteres URL-safe (letras, números, guion y guion bajo), además de los IDs alfanuméricos existentes de 20 caracteres. Desplegar este servicio y el frontend compatible antes de que la API empiece a generar IDs cortos. Pruebas: `npm run build` y `node --test tests/idSala.test.mjs`.


## Sprint 6 — Seguridad y cierre (TS-05)

Habilita US-01 a US-14. El cierre requiere probar los tres servicios en producción y registrar los commits desplegados; una compilación local no acredita estabilidad durante la demo.

El chat acepta hasta 20 mensajes válidos por UID cada 10 segundos, compartidos entre pestañas y salas. El mensaje rechazado no se persiste ni se emite. Se conserva el contrato `{ ok: false, error }`. La señalización AV mantiene sus límites existentes por UID y conexión.

Contrato completo de chat, presencia, video y estados: [EVENTOS.md](docs/EVENTOS.md). Configuración detallada de ICE: [TS-03.md](docs/TS-03.md). Arranque de los tres servicios: [DOCKER.md](docs/DOCKER.md).

Verificación: `npm ci`, `npm run build`, `node --test tests/*.test.mjs`.


Firestore es una dependencia directa de ejecución (`@google-cloud/firestore`), además de Firebase Admin. Esto evita que npm omita el cliente como dependencia opcional al construir la imagen Linux.
