import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { leerCapacidadAv, validarIce } from "../dist/Salas/Domain/configuracionIce.js";
import { crearProveedorIce } from "../dist/config/proveedorIce.js";

test("capacidad AV configurable y acotada", () => {
  assert.equal(leerCapacidadAv(undefined), 8);
  assert.equal(leerCapacidadAv("5"), 5);
  for (const valor of ["", "0", "33", "1.5", " 4", "Infinity"]) {
    assert.throws(() => leerCapacidadAv(valor), /WEBRTC_MAX_PARTICIPANTES/);
  }
});

test("ICE distingue STUN, TURN temporal y configuración inválida", () => {
  const stun = { modo: "solo-stun", iceServers: [{ urls: ["stun:stun.example.test"] }] };
  assert.deepEqual(validarIce(stun), stun);
  assert.equal(validarIce({ ...stun, iceServers: [{ urls: ["https://example.test"] }] }), undefined);
  const turn = {
    modo: "stun-turn", expiraEn: new Date(Date.now() + 60_000).toISOString(),
    iceServers: [{ urls: ["turn:turn.example.test"], username: "fixture", credential: "fixture" }],
  };
  assert.deepEqual(validarIce(turn), turn);
  assert.equal(validarIce({ ...turn, iceServers: stun.iceServers }), undefined);
  assert.equal(validarIce({ ...turn, expiraEn: new Date(0).toISOString() }), undefined);
  assert.equal(validarIce({ ...turn, modo: "solo-stun" }), undefined);
});

const stun = { WEBRTC_ICE_MODE: "solo-stun", WEBRTC_STUN_URLS: "stun:stun.example.test:3478" };
const turn = {
  ...stun, WEBRTC_ICE_MODE: "stun-turn",
  WEBRTC_TURN_URLS: "turn:turn.example.test:3478?transport=udp, turns:turn.example.test:5349?transport=tcp",
  WEBRTC_TURN_USERNAME: "fixture-user",
};

test("STUN requiere un modo explícito y URLs válidas", () => {
  const proveedor = crearProveedorIce(stun);
  assert.deepEqual(proveedor("fixture", "sala"), {
    modo: "solo-stun", iceServers: [{ urls: [stun.WEBRTC_STUN_URLS] }],
  });
  for (const valor of [undefined, "", "https://example.test", "stun:example.test:65536",
    "stun:example.test/path", "stun:example.test?transport=udp", "stun:example.test,"]) {
    assert.equal(crearProveedorIce({ ...stun, WEBRTC_STUN_URLS: valor }), undefined);
  }
  assert.equal(crearProveedorIce({}), undefined);
  assert.equal(crearProveedorIce({ ...stun, WEBRTC_ICE_MODE: "desactivado" }), undefined);
});

test("TURN estático no declara vencimiento ni entrega el secreto administrativo", () => {
  const config = crearProveedorIce({
    ...turn, WEBRTC_TURN_AUTH: "estatica", WEBRTC_TURN_PASSWORD: "fixture-password",
    WEBRTC_TURN_SHARED_SECRET: "fixture-administrativo",
  })("fixture", "sala");
  assert.equal(config.autenticacion, "estatica");
  assert.equal("expiraEn" in config, false);
  assert.equal(config.iceServers[1].credential, "fixture-password");
  assert.equal(config.iceServers[1].urls.length, 2);
  assert.equal(JSON.stringify(config).includes("fixture-administrativo"), false);
  assert.deepEqual(validarIce(config), config);
});

test("TURN temporal firma según ExpressTURN y emite vigencia nueva sin compartir el secreto", () => {
  let reloj = Math.floor(Date.now() / 1000) * 1000;
  const proveedor = crearProveedorIce({
    ...turn, WEBRTC_TURN_AUTH: "expressturn-temporal", WEBRTC_TURN_SHARED_SECRET: "fixture-secret",
    WEBRTC_TURN_TTL_SECONDS: "120",
  }, () => reloj);
  const primero = proveedor("fixture", "sala");
  const fecha = reloj + 120_000;
  const nombre = String(fecha / 1000) + ":fixture-user";
  assert.equal(primero.expiraEn, new Date(fecha).toISOString());
  assert.equal(primero.iceServers[1].username, nombre);
  assert.equal(primero.iceServers[1].credential, createHmac("sha1", "fixture-secret").update(nombre).digest("base64"));
  assert.equal(JSON.stringify(primero).includes("fixture-secret"), false);
  reloj += 125_000;
  const siguiente = proveedor("fixture", "sala");
  assert.notEqual(siguiente.iceServers[1].credential, primero.iceServers[1].credential);
  assert.ok(Date.parse(siguiente.expiraEn) > Date.parse(primero.expiraEn));
});

test("TURN incompleto o inválido falla sin degradarse a STUN", () => {
  for (const extra of [
    {}, { WEBRTC_TURN_AUTH: "estatica" }, { WEBRTC_TURN_AUTH: "expressturn-temporal" },
    { WEBRTC_TURN_AUTH: "estatica", WEBRTC_TURN_PASSWORD: "fixture", WEBRTC_TURN_URLS: "turns:example.test?transport=udp" },
    { WEBRTC_TURN_AUTH: "expressturn-temporal", WEBRTC_TURN_SHARED_SECRET: "fixture", WEBRTC_TURN_TTL_SECONDS: "86401" },
    { WEBRTC_TURN_AUTH: "expressturn-temporal", WEBRTC_TURN_SHARED_SECRET: "fixture", WEBRTC_TURN_TTL_SECONDS: "abc" },
  ]) assert.equal(crearProveedorIce({ ...turn, ...extra }), undefined);
});
