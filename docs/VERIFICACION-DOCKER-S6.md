# Verificación Docker del Sprint 6

Fecha: 15 de diciembre de 2026. Proyecto Compose: `mp2-s6-verificacion`.

## Construcción y servicios

Se construyeron las tres imágenes del Compose integral. La primera compilación de API falló porque npm omitió el cliente opcional de Firestore. Se declaró `@google-cloud/firestore` 9.4.1 como dependencia directa de ambos backends y ambas imágenes compilaron correctamente.

Frontend HTTP 200 en http://localhost:8080/ y en una ruta SPA. API HTTP 200 en http://localhost:3000/ y Swagger en /api-docs/. Realtime HTTP 200 en http://localhost:3001/. Puertos publicados en loopback. El contenedor anterior que ocupaba 8080 se detuvo sin borrar sus datos.

## Comprobaciones contra los contenedores y Firebase

Se crearon cuatro cuentas de prueba temporales y se eliminaron junto con sus perfiles, sala y mensajes al finalizar. Resultados:

- API HTTP 200
- Swagger HTTP 200
- Realtime HTTP 200
- rutas privadas rechazan sesiÃ³n ausente/invÃ¡lida
- JSON invÃ¡lido sin detalles internos
- CORS para frontend en 8080
- Socket.IO rechaza token invÃ¡lido
- cuatro cuentas temporales, autenticaciÃ³n y perfiles
- crear, consultar, editar y rechazar ediciÃ³n ajena
- cuatro sockets autenticados entran en la sala
- chat persistido y recuperado por historial
- lÃ­mite de chat sin persistir el mensaje bloqueado
- cuatro participaciones AV y malla con tres pares por participante
- estado de pantalla sincronizado entre participantes
- limpieza de cuentas y datos temporales

- Solicitud JSON mayor a 100 KB: HTTP 413.
- Ráfaga HTTP: HTTP 429 con Retry-After.

Regresión tras corregir las dependencias: API 33/33 y Realtime 47/47. Los clientes de la prueba son sockets automatizados; no transportaron audio ni video real. El estado presentando confirma sincronización de metadatos y no demuestra una captura de pantalla.

## Límites de esta evidencia

Solo se configuró STUN en el entorno privado local de Realtime. No se verificó TURN ni conectividad entre redes distintas. La sesión audiovisual de cuatro dispositivos durante diez minutos y el despliegue Render/Vercel requieren evidencia independiente. Las vulnerabilidades preexistentes reportadas por npm no se consideran corregidas por este cambio.
