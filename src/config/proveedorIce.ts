import { createHmac } from "node:crypto";
import type { ConfiguracionIce } from "../Salas/Domain/contratoAv.js";
import { urlIceValida, validarIce, type ProveedorIce } from "../Salas/Domain/configuracionIce.js";

type Entorno = Record<string, string | undefined>;

const lista = (valor: string | undefined) => valor?.trim() ? valor.split(",").map((url) => url.trim()) : [];

export function crearProveedorIce(entorno: Entorno, ahora: () => number = Date.now): ProveedorIce | undefined {
  const stun = lista(entorno.WEBRTC_STUN_URLS);
  const servidoresStun = stun.length ? [{ urls: stun }] : [];
  if (entorno.WEBRTC_ICE_MODE === "solo-stun") {
    const ice = validarIce({ modo: "solo-stun", iceServers: servidoresStun });
    return ice ? () => ice : undefined;
  }
  if (entorno.WEBRTC_ICE_MODE !== "stun-turn") return;

  const urls = lista(entorno.WEBRTC_TURN_URLS);
  const usuario = entorno.WEBRTC_TURN_USERNAME;
  if (!usuario?.trim() || stun.length > 16 || urls.length === 0 || urls.length > 16
    || !stun.every((url) => urlIceValida(url, "stun")) || !urls.every((url) => urlIceValida(url, "turn"))) return;

  if (entorno.WEBRTC_TURN_AUTH === "estatica") {
    const ice = validarIce({
      modo: "stun-turn", autenticacion: "estatica",
      iceServers: [...servidoresStun, { urls, username: usuario, credential: entorno.WEBRTC_TURN_PASSWORD }],
    });
    return ice ? () => ice : undefined;
  }
  if (entorno.WEBRTC_TURN_AUTH !== "expressturn-temporal") return;
  const secreto = entorno.WEBRTC_TURN_SHARED_SECRET;
  const ttl = entorno.WEBRTC_TURN_TTL_SECONDS;
  if (!secreto?.trim() || !ttl || !/^\d{1,5}$/.test(ttl) || +ttl < 1 || +ttl > 86_400) return;

  return (): ConfiguracionIce => {
    const vence = Math.floor(ahora() / 1000) + Number(ttl);
    const username = `${vence}:${usuario}`;
    const credential = createHmac("sha1", secreto).update(username).digest("base64");
    return {
      modo: "stun-turn", expiraEn: new Date(vence * 1000).toISOString(),
      iceServers: [...servidoresStun, { urls, username, credential }],
    };
  };
}
