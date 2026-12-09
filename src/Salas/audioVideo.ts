import { randomUUID } from "node:crypto";
import type { Socket } from "socket.io";
import { esIdSalaValido } from "./Domain/idSala.js";
import { idAvValido, leerMedios, leerSenal, objeto, soloCampos } from "./Domain/contratoAv.js";
import type { Acuse, AvFinalizado, CodigoAv, ConfirmacionSenal, EstadoSalaAv, InicioAv, ParticipanteAv, RecibirSenal } from "./Domain/contratoAv.js";
import { leerCapacidadAv, validarIce, type ProveedorIce } from "./Domain/configuracionIce.js";

type Participacion = ParticipanteAv & { socket: Socket; uid: string; exp: number; pendientes: number; timer: ReturnType<typeof setTimeout> };
type Par = { id: string; iniciador: string; receptor: string; fase: "nuevo" | "oferta" | "respuesta"; secuencias: Map<string, number> };
type SalaAv = { revision: number; participantes: Map<string, Participacion>; pares: Map<string, Par> };
export type OpcionesAv = { capacidad?: number; proveedorIce?: ProveedorIce };

const mensajes: Record<CodigoAv, string> = {
  AUTENTICACION_REQUERIDA: "Inicia sesión para usar audio y video.",
  SESION_EXPIRADA: "La sesión expiró. Vuelve a conectarte.",
  FUERA_DE_SALA: "Primero entra a la sala.",
  SALA_NO_DISPONIBLE: "La sala o el perfil ya no están disponibles.",
  AV_YA_ACTIVO: "Tu cuenta ya usa audio y video en otra pestaña de esta sala.",
  SALA_AV_LLENA: "La sala alcanzó el límite de conexiones audiovisuales.",
  CONEXION_OBSOLETA: "La conexión audiovisual ya no está activa.",
  DESTINO_NO_DISPONIBLE: "El destinatario no está disponible.",
  SENAL_INVALIDA: "La solicitud audiovisual no es válida.",
  ENTREGA_NO_CONFIRMADA: "El destinatario no confirmó la señal. Vuelve a negociar.",
  LIMITE_EXCEDIDO: "Hay demasiadas solicitudes audiovisuales. Intenta de nuevo.",
  ICE_NO_DISPONIBLE: "La configuración de audio y video no está disponible.",
  ERROR_INTERNO: "No pudimos completar la operación audiovisual.",
};

function responder<T>(ack: unknown, resultado: Acuse<T>) {
  if (typeof ack === "function") ack(resultado);
}

function fallar(ack: unknown, codigo: CodigoAv) {
  responder(ack, { ok: false, codigo, error: mensajes[codigo] });
}

export function crearAudioVideo({ capacidad = leerCapacidadAv(undefined), proveedorIce }: OpcionesAv = {}) {
  const salas = new Map<string, SalaAv>();
  const actividadUid = new Map<string, Map<string, number>>();

  function obtenerIce(uid: string, salaId: string) {
    try {
      return validarIce(proveedorIce?.(uid, salaId));
    } catch {
      return undefined;
    }
  }

  function limitarUid(uid: string, evento: string, maximo: number) {
    let actividad = actividadUid.get(uid);
    if (!actividad) {
      actividad = new Map();
      actividadUid.set(uid, actividad);
      setTimeout(() => actividadUid.delete(uid), 10_000).unref();
    }
    const cantidad = (actividad.get(evento) ?? 0) + 1;
    actividad.set(evento, cantidad);
    return cantidad <= maximo;
  }

  const vigente = (p: Participacion) =>
    Math.min(p.exp, p.socket.data.exp) * 1000 > Date.now();

  function snapshot(salaId: string, sala: SalaAv, paraAvId: string): EstadoSalaAv {
    const participantes = Array.from(sala.participantes.values(), ({ participanteId, conexionAvId, nombre, esAnfitrion, avatar, medios }) =>
      ({ participanteId, conexionAvId, nombre, esAnfitrion, ...(avatar && { avatar }), medios }));
    const pares = Array.from(sala.pares.values()).flatMap(({ id, iniciador, receptor }) => {
      if (paraAvId !== iniciador && paraAvId !== receptor) return [];
      return [{ parId: id, remotoAvId: paraAvId === iniciador ? receptor : iniciador, iniciadorAvId: iniciador }];
    });
    return { salaId, paraAvId, revision: sala.revision, participantes, pares };
  }

  function publicar(salaId: string, sala: SalaAv) {
    sala.revision++;
    for (const { socket, conexionAvId } of sala.participantes.values()) {
      socket.emit("av:estado-sala", snapshot(salaId, sala, conexionAvId));
    }
  }

  function retirar(salaId: string, participante: Participacion, motivo?: AvFinalizado["motivo"]) {
    const sala = salas.get(salaId);
    if (!sala?.participantes.delete(participante.conexionAvId)) return;
    clearTimeout(participante.timer);
    for (const [id, par] of sala.pares) {
      if (par.iniciador === participante.conexionAvId || par.receptor === participante.conexionAvId) sala.pares.delete(id);
    }
    if (motivo) participante.socket.emit("av:finalizado", { salaId, conexionAvId: participante.conexionAvId, motivo } satisfies AvFinalizado);
    if (sala.participantes.size === 0) salas.delete(salaId);
    else publicar(salaId, sala);
  }

  function retirarSocket(salaId: string, socket: Socket) {
    for (const participante of salas.get(salaId)?.participantes.values() ?? []) {
      if (participante.socket === socket) retirar(salaId, participante);
    }
  }

  function retirarSala(salaId: string) {
    const sala = salas.get(salaId);
    if (!sala) return;
    salas.delete(salaId);
    for (const { socket, conexionAvId, timer } of sala.participantes.values()) {
      clearTimeout(timer);
      socket.emit("av:finalizado", { salaId, conexionAvId, motivo: "sala-eliminada" } satisfies AvFinalizado);
    }
  }

  function registrar(socket: Socket, ingresos: Map<string, symbol>, leerSala: (id: string) =>
    Promise<{ participanteId: string; nombre: string; esAnfitrion: boolean; avatar?: string } | undefined>) {
    const limites = new Map<string, { hasta: number; cantidad: number }>();
    function limitar(clave: string, maximo: number, ventana: number) {
      const ahora = Date.now();
      let limite = limites.get(clave);
      if (!limite || limite.hasta <= ahora) {
        limite = { hasta: ahora + ventana, cantidad: 0 };
        limites.set(clave, limite);
      }
      return ++limite.cantidad <= maximo;
    }

    function autorizar(salaId: unknown): CodigoAv | undefined {
      if (!socket.connected || typeof socket.data.uid !== "string" || !socket.data.uid) return "AUTENTICACION_REQUERIDA";
      if (typeof socket.data.exp !== "number" || !Number.isFinite(socket.data.exp) || socket.data.exp * 1000 <= Date.now()) return "SESION_EXPIRADA";
      if (!esIdSalaValido(salaId)) return "SENAL_INVALIDA";
      if (!ingresos.has(salaId) || !socket.rooms.has(salaId)) return "FUERA_DE_SALA";
    }

    socket.on("av:iniciar", async (entrada: unknown, ack: unknown) => {
      if (typeof ack !== "function") return;
      if (!limitar("inicio", 10, 10_000)) return fallar(ack, "LIMITE_EXCEDIDO");
      const campos = objeto(entrada);
      if (!soloCampos(campos, ["salaId", "medios"])) return fallar(ack, "SENAL_INVALIDA");
      const { salaId, medios: datos } = campos;
      const error = autorizar(salaId);
      if (error) return fallar(ack, error);
      const medios = leerMedios(datos);
      if (!esIdSalaValido(salaId) || !medios) return fallar(ack, "SENAL_INVALIDA");
      const ingreso = ingresos.get(salaId);
      const uid: string = socket.data.uid;
      if (!limitarUid(uid, "av:iniciar", 20)) return fallar(ack, "LIMITE_EXCEDIDO");
      try {
        const perfil = await leerSala(salaId);
        const errorActual = autorizar(salaId);
        if (errorActual) return fallar(ack, errorActual);
        if (ingresos.get(salaId) !== ingreso) return fallar(ack, "CONEXION_OBSOLETA");
        if (!perfil) return fallar(ack, "SALA_NO_DISPONIBLE");
        const existente = salas.get(salaId);
        const activa = Array.from(existente?.participantes.values() ?? []).find((p) => p.uid === uid);
        if (activa && activa.socket !== socket) return fallar(ack, "AV_YA_ACTIVO");
        if (!activa && existente && existente.participantes.size >= capacidad) return fallar(ack, "SALA_AV_LLENA");
        const ice = obtenerIce(uid, salaId);
        if (!ice) return fallar(ack, "ICE_NO_DISPONIBLE");
        if (activa && existente) {
          return responder<InicioAv>(ack, { ok: true, data: {
            conexionAvId: activa.conexionAvId, estado: snapshot(salaId, existente, activa.conexionAvId), ice,
          } });
        }
        const sala: SalaAv = existente ?? { revision: 0, participantes: new Map(), pares: new Map() };
        const conexionAvId = randomUUID();
        const exp: number = socket.data.exp;
        const timer = setTimeout(() => {
          const participante = salas.get(salaId)?.participantes.get(conexionAvId);
          if (participante) retirar(salaId, participante, "sesion-expirada");
        }, exp * 1000 - Date.now());
        timer.unref();
        for (const iniciador of sala.participantes.keys()) {
          const id = randomUUID();
          sala.pares.set(id, { id, iniciador, receptor: conexionAvId, fase: "nuevo", secuencias: new Map() });
        }
        sala.participantes.set(conexionAvId, { conexionAvId, ...perfil, medios, socket, uid, exp, pendientes: 0, timer });
        salas.set(salaId, sala);
        publicar(salaId, sala);
        responder<InicioAv>(ack, { ok: true, data: { conexionAvId, estado: snapshot(salaId, sala, conexionAvId), ice } });
      } catch {
        fallar(ack, "ERROR_INTERNO");
      }
    });

    function operar(evento: string, campos: string[], accion: (datos: Record<string, unknown>, sala: SalaAv, participante: Participacion, salaId: string, ack: unknown) => void) {
      socket.on(evento, (entrada: unknown, ack: unknown) => {
        if (typeof ack !== "function") return;
        if (!limitar(evento, evento === "av:senal" ? 240 : 20, 10_000)) return fallar(ack, "LIMITE_EXCEDIDO");
        const datos = objeto(entrada);
        if (!soloCampos(datos, ["salaId", "conexionAvId", ...campos])) return fallar(ack, "SENAL_INVALIDA");
        const { salaId, conexionAvId } = datos;
        const error = autorizar(salaId);
        if (error) return fallar(ack, error);
        if (!esIdSalaValido(salaId) || !idAvValido(conexionAvId)) return fallar(ack, "SENAL_INVALIDA");
        if (!limitarUid(socket.data.uid, evento, evento === "av:senal" ? 480 : 40)) return fallar(ack, "LIMITE_EXCEDIDO");
        const sala = salas.get(salaId);
        const participante = sala?.participantes.get(conexionAvId);
        if (!sala || !participante || participante.socket !== socket) {
          if (evento === "av:detener") return responder(ack, { ok: true, data: { detenido: true } });
          return fallar(ack, "CONEXION_OBSOLETA");
        }
        accion(datos, sala, participante, salaId, ack);
      });
    }

    operar("av:medios", ["medios"], (datos, sala, participante, salaId, ack) => {
      const medios = leerMedios(datos.medios);
      if (!medios) return fallar(ack, "SENAL_INVALIDA");
      if (medios.camara !== participante.medios.camara
        || medios.microfono !== participante.medios.microfono
        || medios.presentando !== participante.medios.presentando) {
        participante.medios = medios;
        publicar(salaId, sala);
      }
      responder(ack, { ok: true, data: { revision: sala.revision } });
    });

    operar("av:detener", [], (_datos, _sala, participante, salaId, ack) => {
      retirar(salaId, participante);
      responder(ack, { ok: true, data: { detenido: true } });
    });

    operar("av:senal", ["destinoAvId", "parId", "secuencia", "senal"], (datos, sala, emisor, salaId, ack) => {
      const { destinoAvId, parId, secuencia } = datos;
      const senal = leerSenal(datos.senal);
      if (!idAvValido(destinoAvId) || !idAvValido(parId)
        || typeof secuencia !== "number" || !Number.isSafeInteger(secuencia) || secuencia <= 0 || !senal) {
        return fallar(ack, "SENAL_INVALIDA");
      }
      const destino = sala.participantes.get(destinoAvId);
      const par = sala.pares.get(parId);
      const origenAvId = emisor.conexionAvId;
      const inicia = par?.iniciador === origenAvId;
      if (!destino?.socket.connected || !destino.socket.rooms.has(salaId) || !vigente(destino) || !par
        || !(inicia ? par.receptor === destinoAvId : par.receptor === origenAvId && par.iniciador === destinoAvId)) {
        return fallar(ack, "DESTINO_NO_DISPONIBLE");
      }
      if (secuencia <= (par.secuencias.get(origenAvId) ?? 0)) return fallar(ack, "CONEXION_OBSOLETA");
      if (emisor.pendientes >= 32) return fallar(ack, "LIMITE_EXCEDIDO");
      if (senal.type === "offer" && (!inicia || par.fase !== "nuevo")) return fallar(ack, "SENAL_INVALIDA");
      if (senal.type === "answer" && (inicia || par.fase !== "oferta")) return fallar(ack, "SENAL_INVALIDA");
      if (senal.type === "offer") par.fase = "oferta";
      if (senal.type === "answer") par.fase = "respuesta";
      par.secuencias.set(origenAvId, secuencia);
      const mensaje: RecibirSenal = { salaId, origenAvId, destinoAvId, parId, secuencia, senal };
      // Socket.IO excludes packets with acknowledgements from connection-state recovery.
      emisor.pendientes++;
      destino.socket.timeout(2000).emit("av:senal", mensaje, (error: Error | null, confirmacion: unknown) => {
        emisor.pendientes--;
        if (salas.get(salaId)?.pares.get(parId) !== par || !vigente(emisor) || !vigente(destino)) {
          return fallar(ack, "CONEXION_OBSOLETA");
        }
        const datos = objeto(confirmacion);
        if (error || datos.recibida !== true || !soloCampos(datos, ["recibida"])) return fallar(ack, "ENTREGA_NO_CONFIRMADA");
        responder<ConfirmacionSenal>(ack, { ok: true, data: { aceptada: true, recibida: true } });
      });
    });
  }

  return { registrar, retirarSocket, retirarSala };
}
