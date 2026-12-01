# Docker Compose y Swagger · Sprint 4

## Servicios y red

| Servicio | Contexto desde el worktree | Puerto interno | Puerto publicado por defecto |
| --- | --- | --- | --- |
| API | `../backend-api` | 3000 | 3000 |
| Realtime TS-03 | El worktree actual | 3001 | 3001 |
| Frontend | `../frontend` | 80 | 8080 |

Compose usa su red por proyecto y registra los nombres `backend-api`, `backend-realtime` y `frontend` dentro de esa red. El navegador usa `localhost` y los puertos publicados. Vite incorpora esas URLs al construir la imagen del frontend. Los tres servicios pueden iniciar de forma independiente. Comprueba las respuestas HTTP antes de usar la aplicación.

La API actual admite `http://localhost:8080` por CORS, por eso el Compose integral mantiene ese origen. Realtime lo admite por defecto. Si configuras `CLIENT_ORIGINS` en su entorno privado, incluye el origen del frontend de Docker. Los puertos del host se publican solo en loopback.

La API y Realtime usan sus Dockerfiles con Node 24. El Compose integral compila el frontend con Node 24 y sirve los archivos con Nginx. El lockfile del frontend contiene paquetes de Firebase que requieren Node 24.12.0 o superior. El Dockerfile independiente del repo frontend y su `.dockerignore` requieren revisión del FE Lead. El Dockerfile inline copia explícitamente el código público, manifiestos y configuración de build, por lo que `.env.local` no se copia a ninguna capa.

## Configuración y ejecución aislada

1. Prepara el `.env` ignorado de Realtime con Firebase, CORS e ICE conforme a `.env.example`. Usa la ruta absoluta existente de la credencial de Firebase. Compose monta ese archivo en solo lectura para ambos backends. Conserva el `.env` privado de API y la configuración pública `VITE_FIREBASE_*` en el `.env` de frontend.
2. Verifica que los tres puertos publicados estén libres. Si ya hay una API en 3000, usa un puerto alternativo con `MP2_API_PORT`. `MP2_REALTIME_PORT` también cambia el puerto publicado y la URL de Vite, sin cambiar el puerto interno del servicio. El origen del navegador sigue siendo `http://localhost:8080`.
3. Desde el worktree de TS-03, ejecuta este ejemplo PowerShell.

   ```powershell
   $env:MP2_API_PORT = '13000'
   $env:MP2_REALTIME_PORT = '13001'
   $compose = @('-p','mp2-s4-ts03','--env-file','.env','--env-file','../frontend/.env','-f','docker-compose.full.yml')
   docker compose @compose config --quiet
   docker compose @compose up -d --build
   docker compose @compose ps
   ```

4. Comprueba API en `http://localhost:13000/`, Swagger en `http://localhost:13000/api-docs/`, Realtime en `http://localhost:13001/` y frontend en `http://localhost:8080/`. Usa el hostname `localhost` en el navegador para que coincida con CORS. La publicación loopback permite probar con clientes en la máquina anfitriona.
5. Retira los contenedores y la red de prueba con `docker compose @compose down`. Evita `down -v` o podas. El nombre del proyecto distingue este entorno de los contenedores existentes.

El `env_file` del servicio Realtime suministra las variables ICE al contenedor en ejecución. Los argumentos de build del frontend contienen solo URLs y configuración pública del SDK web. Evita imprimir la configuración resuelta o el entorno íntegro del contenedor. Los valores de credenciales y la ruta privada no deben entrar al repositorio ni a las imágenes.

## Swagger, autenticación y despliegue

Backend API posee los endpoints HTTP de usuarios, salas e historial. Verifica `GET /api-docs/` y que el esquema publique Bearer JWT. Comprueba que las rutas protegidas devuelvan 401 sin token. El Compose fija `API_URL` con el puerto público para el servidor anunciado por Swagger. TS-03 documenta los eventos Socket.IO en [TS-03](TS-03.md).

## Evidencia local · Prompt 10

- El proyecto `mp2-s4-ts03` se construyó y arrancó con el archivo integral y sin override. API en 13000, Realtime en 13001 y frontend en 8080 respondieron por HTTP. También respondieron Swagger y la ruta de ingreso de la SPA. El frontend incorporó ambas URLs de localhost. Los dos backends aceptaron el origen del frontend y el DNS interno resolvió los nombres de servicio.
- Los backends ejecutaron Node 24.22.2. El build del frontend con Node 24 completó sin `EBADENGINE`. npm reportó paquetes obsoletos, avisos de scripts de instalación y 13 vulnerabilidades de dependencias. Se conservaron los lockfiles.
- El contenedor nuevo de API publicó usuarios, salas, historial y Bearer JWT en Swagger. El perfil sin token devolvió 401. El contenedor anterior que ocupa 3000 solo anunciaba `/api/pruebas` y devolvía 404 para el perfil. Se dejó intacto.
- Ambos montajes Firebase resultaron legibles en solo lectura. Realtime rechazó el handshake sin token. Dentro del contenedor, un servidor efímero con el proveedor ICE efectivo y dobles de Auth y Firestore verificó la entrega privada, el aislamiento del snapshot y del replay, el fallo controlado, presencia y chat. Las escrituras del chat de prueba quedaron en memoria.
- Se revisaron tres imágenes exportadas y 21 capas únicas, sin coincidencias literales con las credenciales TURN ni la ruta privada comprobada, y sin los archivos privados buscados. Los logs de los tres contenedores se revisaron sin imprimir valores. El proyecto de prueba quedó sin contenedores ni red después de la limpieza. La API original y TS-03 nativo siguieron respondiendo.
- La conectividad relay en navegador corresponde a los prompts previos. Este arranque no usó cuentas reales ni realizó pruebas AV desde el frontend.

En Render, mantener separados los dos backends. Configurar Firebase Admin con la identidad autorizada, `FIREBASE_PROJECT_ID`, `GOOGLE_APPLICATION_CREDENTIALS` y `CLIENT_ORIGINS` en Realtime, además de las variables `WEBRTC_*` descritas en TS-03. El puerto de ejecución lo suministra el entorno. Configurar las URLs de los servicios y Firebase Auth público en Vercel. ExpressTURN se consume desde los navegadores autorizados. La configuración válida dentro del contenedor y una prueba relay real desde un navegador son comprobaciones diferentes.
