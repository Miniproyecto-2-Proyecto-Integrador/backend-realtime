# Cierre técnico Sprint 6

TS-05 habilita US-01 a US-14: autenticación, errores controlados y límites de abuso.

## Despliegue y Docker

Frontend: https://frontend-mp2-delta.vercel.app/ (Vercel). API: https://backend-api-02pq.onrender.com/ y Realtime: https://backend-realtime-enj6.onrender.com/ (Render, usando el Dockerfile de cada repositorio). Los enlaces no certifican la versión desplegada.

El Compose integral está en `docker-compose.full.yml`: construye frontend, API y Realtime. Mantener los tres repositorios hermanos y seguir [DOCKER.md](DOCKER.md). Los Compose individuales `docker-compose.yml` levantan solo su servicio; no confundirlos con el integral.

## Documentación

Swagger HTTP: https://backend-api-02pq.onrender.com/api-docs/ . Eventos: [EVENTOS.md](EVENTOS.md). Los README de cada servicio describen propósito, Docker y variables. El README de frontend documenta `VITE_API_URL`, `VITE_REALTIME_URL` y configuración pública Firebase; solo los backends usan la cuenta de servicio.

## Evidencia requerida de producción

Registrar commit e identificador de despliegue de cada servicio, disponibilidad, Swagger, respuestas 401/403/429, rechazo de JSON inválido y prueba de chat sin emisión del mensaje bloqueado. Probar cuatro participantes durante diez minutos, entrada tardía, cambios de micrófono/cámara, inicio y fin de pantalla, chat e historial. Guardar video, fecha y errores observados. No marcar estabilidad como aprobada sin ejecutar esta sesión.
