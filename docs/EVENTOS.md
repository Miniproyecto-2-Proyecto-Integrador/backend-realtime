# Eventos de tiempo real

El cliente conecta con `auth.token` (ID token Firebase). El servidor verifica sesión, revocación y pertenencia a la sala. Los acuses usan `{ ok, data?, error? }`; AV agrega `codigo` en errores. Los medios viajan por WebRTC o TURN; el servidor releva señalización.

| Evento | Dirección y entrada | Resultado |
| --- | --- | --- |
| sala:unir | Cliente → servidor, ID | Valida perfil/sala y devuelve nombre, rol y participantes. |
| sala:salir | Cliente → servidor, ID | Retira pertenencia y AV. |
| sala:presencia | Servidor → sala | `{ id, cantidad, participantes, cambio? }`; cambio indica entrada o salida. |
| sala:actualizada | Servidor → sala | `{ id, nombre }` tras actualizar por API. |
| sala:eliminada | Servidor → sala | `{ id }`; cierra la participación en sala. |
| chat:enviar | Cliente → servidor, `{ id, texto }` | Persiste y confirma al emisor con `esPropio: true`. Texto de 1 a 2000 caracteres. Límite: 20 mensajes/10 s por UID. |
| chat:mensaje | Servidor → otros miembros | `{ id, salaId, autor, texto, creadoEn, esPropio: false }`. |
| av:iniciar | Cliente → servidor, `{ salaId, medios }` | Acuse privado con identidad AV, estado y configuración ICE. |
| av:medios | Cliente → servidor, `{ salaId, conexionAvId, medios }` | Actualiza cámara, micrófono y presentación; confirma revisión. |
| av:estado-sala | Servidor → participante AV | `{ salaId, paraAvId, revision, participantes, pares }`; cada destinatario recibe solo sus pares. Incluye estados para llegada tardía. |
| av:senal | Cliente → servidor → par | SDP/ICE dirigido; valida destino, par y secuencia; el receptor confirma recepción. |
| av:detener | Cliente → servidor | `{ salaId, conexionAvId }`; retira pares de esa sesión AV. |
| av:finalizado | Servidor → cliente | Identidad AV y motivo de finalización. |

`medios` admite `camara` y `microfono`: `activo`, `inactivo` o `no-disponible`. `presentando` es booleano opcional; la instantánea lo incluye cuando es true. Detener pantalla usa `av:medios` con false y conserva AV. El frontend restaura la pista previa y libera la captura de pantalla.

Los eventos heredados `sala:actualizar` y `sala:eliminar` verifican propiedad; se recomienda usar PATCH y DELETE REST. Los estados AV se mantienen en memoria: tras reiniciar Realtime el cliente debe volver a iniciar AV. Los límites también son locales al proceso; varias réplicas necesitan almacenamiento compartido antes de escalar.

Véase [TS-03](TS-03.md) para los payloads completos, secuencias, errores AV, reconexión y configuración ICE. Nunca publicar tokens, SDP o credenciales TURN en capturas o logs de evidencia.
