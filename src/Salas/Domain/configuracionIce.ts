import { isIP } from "node:net";
import { objeto, type ConfiguracionIce } from "./contratoAv.js";

export type ProveedorIce = (uid: string, salaId: string) => ConfiguracionIce | undefined;

export function urlIceValida(valor: unknown, familia: "stun" | "turn"): valor is string {
  if (typeof valor !== "string" || valor.length > 512) return false;
  const partes = /^(stuns?|turns?):(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::(\d{1,5}))?(?:\?transport=(udp|tcp))?$/i.exec(valor);
  if (!partes) return false;
  const [, esquema, host, puerto, transporte] = partes.map((parte) => parte?.toLowerCase());
  if (!esquema.startsWith(familia) || (puerto && (+puerto < 1 || +puerto > 65535))) return false;
  if (transporte && (familia === "stun" || (esquema === "turns" && transporte !== "tcp"))) return false;
  if (host.startsWith("[")) return isIP(host.slice(1, -1)) === 6;
  return host.length <= 253 && host.replace(/\.$/, "").split(".")
    .every((etiqueta) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(etiqueta));
}

export function validarIce(valor: unknown): ConfiguracionIce | undefined {
  const { modo, iceServers, expiraEn, autenticacion } = objeto(valor);
  if (modo !== "solo-stun" && modo !== "stun-turn") return;
  if (!Array.isArray(iceServers) || iceServers.length === 0 || iceServers.length > 16) return;
  const servidores: ConfiguracionIce["iceServers"] = [];
  let tieneTurn = false;
  for (const entrada of iceServers) {
    const { urls, username, credential } = objeto(entrada);
    if (!Array.isArray(urls) || urls.length === 0 || urls.length > 16) return;
    if (urls.every((url) => urlIceValida(url, "stun"))) {
      if (username !== undefined || credential !== undefined) return;
      servidores.push({ urls: [...urls] });
    } else if (modo === "stun-turn" && urls.every((url) => urlIceValida(url, "turn"))
      && typeof username === "string" && username.trim() && typeof credential === "string" && credential.trim()) {
      servidores.push({ urls: [...urls], username, credential });
      tieneTurn = true;
    } else return;
  }
  if (modo === "solo-stun" && expiraEn === undefined && autenticacion === undefined) return { modo, iceServers: servidores };
  if (modo !== "stun-turn" || !tieneTurn) return;
  if (autenticacion === "estatica" && expiraEn === undefined) return { modo, iceServers: servidores, autenticacion };
  if (autenticacion !== undefined || typeof expiraEn !== "string") return;
  const fecha = new Date(expiraEn);
  if (fecha.getTime() > Date.now() && fecha.toISOString() === expiraEn) return { modo, iceServers: servidores, expiraEn };
}

export function leerCapacidadAv(valor: string | undefined): number {
  if (valor === undefined) return 8;
  const capacidad = Number(valor);
  if (!/^\d+$/.test(valor) || !Number.isInteger(capacidad) || capacidad < 1 || capacidad > 32) {
    throw new Error("WEBRTC_MAX_PARTICIPANTES debe ser un entero de 1 a 32.");
  }
  return capacidad;
}
