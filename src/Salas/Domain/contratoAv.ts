export type EstadoDispositivo = "activo" | "inactivo" | "no-disponible";
export type Medios = { camara: EstadoDispositivo; microfono: EstadoDispositivo; presentando?: boolean };
export type ParticipanteAv = { participanteId: string; conexionAvId: string; nombre: string; esAnfitrion: boolean; avatar?: string; medios: Medios };
export type ParAv = { parId: string; remotoAvId: string; iniciadorAvId: string };
export type EstadoSalaAv = { salaId: string; paraAvId: string; revision: number; participantes: ParticipanteAv[]; pares: ParAv[] };
export type Senal =
  | { type: "offer" | "answer"; sdp: string }
  | { type: "candidate"; candidate: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null; usernameFragment?: string | null } };
export type IniciarAv = { salaId: string; medios: Medios };
export type IdentidadAv = { salaId: string; conexionAvId: string };
export type CambiarMedios = IdentidadAv & { medios: Medios };
export type EnviarSenal = IdentidadAv & { destinoAvId: string; parId: string; secuencia: number; senal: Senal };
export type RecibirSenal = Omit<EnviarSenal, "conexionAvId"> & { origenAvId: string };
export type AcuseDestinoSenal = { recibida: true };
export type ConfirmacionSenal = { aceptada: true; recibida: true };
type ServidorIce = { urls: string[]; username?: never; credential?: never }
  | { urls: string[]; username: string; credential: string };
export type ConfiguracionIce =
  | { modo: "solo-stun"; iceServers: ServidorIce[]; expiraEn?: never; autenticacion?: never }
  | { modo: "stun-turn"; iceServers: ServidorIce[]; expiraEn: string; autenticacion?: never }
  | { modo: "stun-turn"; iceServers: ServidorIce[]; autenticacion: "estatica"; expiraEn?: never };
export type CodigoAv =
  | "AUTENTICACION_REQUERIDA" | "SESION_EXPIRADA" | "FUERA_DE_SALA" | "SALA_NO_DISPONIBLE"
  | "AV_YA_ACTIVO" | "SALA_AV_LLENA" | "CONEXION_OBSOLETA" | "DESTINO_NO_DISPONIBLE"
  | "SENAL_INVALIDA" | "ENTREGA_NO_CONFIRMADA" | "LIMITE_EXCEDIDO" | "ICE_NO_DISPONIBLE" | "ERROR_INTERNO";
export type Acuse<T> = { ok: true; data: T } | { ok: false; codigo: CodigoAv; error: string };
export type InicioAv = { conexionAvId: string; estado: EstadoSalaAv; ice: ConfiguracionIce };
export type AvFinalizado = IdentidadAv & { motivo: "sesion-expirada" | "sala-eliminada" };

export const objeto = (valor: unknown): Record<string, unknown> =>
  valor !== null && typeof valor === "object" && !Array.isArray(valor) ? valor as Record<string, unknown> : {};

export const soloCampos = (valor: Record<string, unknown>, campos: string[]) =>
  Object.keys(valor).every((campo) => campos.includes(campo));

const dispositivo = (valor: unknown): valor is EstadoDispositivo =>
  valor === "activo" || valor === "inactivo" || valor === "no-disponible";

export function leerMedios(valor: unknown): Medios | undefined {
  const datos = objeto(valor);
  if (!soloCampos(datos, ["camara", "microfono", "presentando"])) return;
  const { camara, microfono, presentando } = datos;
  if (!dispositivo(camara) || !dispositivo(microfono)) return;
  if (presentando !== undefined && typeof presentando !== "boolean") return;
  return { camara, microfono, ...(presentando === true && { presentando }) };
}

export const idAvValido = (valor: unknown): valor is string =>
  typeof valor === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(valor);

const texto = (valor: unknown, limite: number): valor is string =>
  typeof valor === "string" && valor.length <= limite && Buffer.byteLength(valor) <= limite && valor.trim().length > 0;

export function leerSenal(valor: unknown): Senal | undefined {
  const datos = objeto(valor);
  const { type, sdp, candidate } = datos;
  if ((type === "offer" || type === "answer") && soloCampos(datos, ["type", "sdp"])
    && texto(sdp, 65536) && /^v=0\r?\n/.test(sdp)) return { type, sdp };
  if (type !== "candidate" || !soloCampos(datos, ["type", "candidate"])) return;
  const campos = objeto(candidate);
  if (!soloCampos(campos, ["candidate", "sdpMid", "sdpMLineIndex", "usernameFragment"])) return;
  const { candidate: linea, sdpMid, sdpMLineIndex, usernameFragment } = campos;
  if (!texto(linea, 4096) || !linea.startsWith("candidate:")) return;
  if (sdpMid !== null && !texto(sdpMid, 256)) return;
  if (sdpMLineIndex !== null && (typeof sdpMLineIndex !== "number" || !Number.isSafeInteger(sdpMLineIndex) || sdpMLineIndex < 0 || sdpMLineIndex > 65535)) return;
  if (sdpMid === null && sdpMLineIndex === null) return;
  if (usernameFragment !== undefined && usernameFragment !== null && !texto(usernameFragment, 256)) return;
  return { type, candidate: { candidate: linea, sdpMid, sdpMLineIndex, ...(usernameFragment !== undefined && { usernameFragment }) } };
}
