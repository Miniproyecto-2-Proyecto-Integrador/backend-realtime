import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { io as conectar } from 'socket.io-client';
import { registrarEventos } from '../dist/Salas/tiempoReal.js';
import { crearProveedorIce } from '../dist/config/proveedorIce.js';

const SALA = 'Ab3_xY-9';
const OTRA = 'Zz9_wV-1';
const proveedorStun = crearProveedorIce({
  WEBRTC_ICE_MODE: 'solo-stun',
  WEBRTC_STUN_URLS: 'stun:stun.example.test:3478',
});
const usuarios = { anfitrion: 'ana', luis: 'luis', zoe: 'zoe', mario: 'mario' };
let salas, mensajes, escuchas, iceDisponible, demorarLectura, proveedorPrueba;
const instantanea = (id) => {
  const d = salas[id];
  return { id, exists: Boolean(d), get: (k) => d?.[k] };
};
const snapUsuario = (uid) => ({ id: uid, exists: uid in usuarios, get: (k) => (k === 'username' ? usuarios[uid] : undefined) });
const refSala = (id) => ({
  id, tipo: 'sala',
  get: async () => instantanea(id),
  onSnapshot(alRecibir) {
    const escucha = { id, alRecibir };
    escuchas.push(escucha);
    setImmediate(() => alRecibir(instantanea(id)));
    return () => { escucha.cerrada = true; };
  },
  collection: () => ({ doc: () => ({ id: `msg${mensajes.length + 1}`, tipo: 'mensaje', sala: id }) }),
});
const refUsuario = (uid) => ({ id: uid, tipo: 'usuario', get: async () => snapUsuario(uid) });
const leer = (ref) => (ref.tipo === 'sala' ? instantanea(ref.id) : snapUsuario(ref.id));
const db = {
  collection: (nombre) => ({ doc: (id) => (nombre === 'rooms' ? refSala(id) : refUsuario(id)) }),
  getAll: async (...refs) => demorarLectura ? demorarLectura(refs.map(leer)) : refs.map(leer),
  runTransaction: async (cb) => cb({
    getAll: async (...refs) => refs.map(leer),
    create: (ref, datos) => mensajes.push({ ref, datos }),
    update: () => {},
  }),
  recursiveDelete: async () => {},
};
const auth = {
  verifyIdToken: async (token) => {
    if (!(token in usuarios)) throw new Error('token inválido');
    return { uid: token, exp: Math.floor(Date.now() / 1000) + 3600 };
  },
};

let http, io, puerto;
const clientes = [];
test.beforeEach(async () => {
  http = createServer();
  io = new Server(http, { connectionStateRecovery: { maxDisconnectionDuration: 60000, skipMiddlewares: false } });
  registrarEventos(io, { auth, db, av: { proveedorIce: (...args) => proveedorPrueba ? proveedorPrueba(...args) : iceDisponible
    ? proveedorStun(...args)
    : undefined } });
  await new Promise((resolver) => http.listen(0, resolver));
  puerto = http.address().port;
});
test.afterEach(async () => {
  clientes.splice(0).forEach((c) => c.close());
  await io.close();
});
test.beforeEach(() => {
  salas = {
    [SALA]: { nombre: 'Estudio', propietarioUid: 'anfitrion' },
    [OTRA]: { nombre: 'Otra', propietarioUid: 'anfitrion' },
  };
  mensajes = [];
  escuchas = [];
  iceDisponible = true;
  proveedorPrueba = undefined;
  demorarLectura = undefined;
});
const crear = async (token) => {
  const cliente = conectar(`http://localhost:${puerto}`, { auth: { token }, reconnectionDelay: 20 });
  clientes.push(cliente);
  await new Promise((resolver, rechazar) => {
    cliente.once('connect', resolver);
    cliente.once('connect_error', rechazar);
  });
  return cliente;
};
const unir = (cliente, id = SALA) => new Promise((resolver) => cliente.emit('sala:unir', id, resolver));
const esperar = (cliente, evento, ms = 1500) => new Promise((resolver, rechazar) => {
  const t = setTimeout(() => rechazar(new Error(`No llegó ${evento}`)), ms);
  cliente.once(evento, (datos, confirmar) => {
    clearTimeout(t);
    if (evento === 'av:senal') confirmar({ recibida: true });
    resolver(datos);
  });
});
const silencio = (cliente, evento, ms = 250) => new Promise((resolver, rechazar) => {
  const alRecibir = () => rechazar(new Error(`Llegó ${evento} inesperado`));
  cliente.once(evento, alRecibir);
  setTimeout(() => { cliente.off(evento, alRecibir); resolver(); }, ms);
});

test('sin token válido la conexión se rechaza', async () => {
  await assert.rejects(crear('desconocido'), /No autorizado/);
});
test('al unirse devuelve rol, nombre y participantes; los demás ven quién entró', async () => {
  const ana = await crear('anfitrion');
  const resAna = await unir(ana);
  const [{ participanteId, ...anaPublica }] = resAna.data.participantes;
  assert.match(participanteId, /^[\w-]{43}$/);
  assert.deepEqual(anaPublica, { nombre: 'ana', esAnfitrion: true });
  assert.equal(resAna.data.rol, 'administrador');
  const aviso = esperar(ana, 'sala:presencia');
  const luis = await crear('luis');
  const resLuis = await unir(luis);
  assert.equal(resLuis.data.rol, 'participante');
  assert.deepEqual(resLuis.data.participantes.map((p) => p.nombre), ['ana', 'luis']);
  const presencia = await aviso;
  assert.equal(presencia.cantidad, 2);
  assert.deepEqual(presencia.cambio, { tipo: 'entro', nombre: 'luis' });
});
test('un ID inexistente se rechaza con mensaje claro', async () => {
  const luis = await crear('luis');
  assert.match((await unir(luis, 'Nn0_nN-0')).error, /no existe/);
  assert.match((await unir(luis, '')).error, /no es válido/);
});
test('el mensaje llega a la misma sala con hora y esPropio, y se guarda; a otra sala no', async () => {
  const ana = await crear('anfitrion'); await unir(ana);
  const luis = await crear('luis'); await unir(luis);
  const zoe = await crear('zoe'); await unir(zoe, OTRA);
  const recibido = esperar(luis, 'chat:mensaje');
  const ruido = silencio(zoe, 'chat:mensaje');
  const ack = await new Promise((r) => ana.emit('chat:enviar', { id: SALA, texto: '  Hola  ' }, r));
  assert.equal(ack.ok, true);
  assert.equal(ack.data.esPropio, true);
  assert.equal(ack.data.texto, 'Hola');
  const mensaje = await recibido;
  assert.equal(mensaje.esPropio, false);
  assert.equal(mensaje.autor, 'ana');
  assert.equal(mensaje.id, ack.data.id);
  assert.ok(!Number.isNaN(Date.parse(mensaje.creadoEn)));
  await ruido;
  assert.equal(mensajes.length, 1);
  assert.equal(mensajes[0].datos.autorUid, 'anfitrion');
});
test('un mensaje vacío no se envía ni se guarda', async () => {
  const ana = await crear('anfitrion'); await unir(ana);
  const ack = await new Promise((r) => ana.emit('chat:enviar', { id: SALA, texto: '   ' }, r));
  assert.equal(ack.ok, false);
  assert.equal(mensajes.length, 0);
});
test('no se puede escribir en una sala sin haber entrado', async () => {
  const luis = await crear('luis');
  const ack = await new Promise((r) => luis.emit('chat:enviar', { id: SALA, texto: 'Hola' }, r));
  assert.match(ack.error, /Primero entra/);
});
test('dos pestañas de la misma persona cuentan una vez y no se anuncian dos veces', async () => {
  const ana = await crear('anfitrion'); await unir(ana);
  const luis1 = await crear('luis'); await unir(luis1);
  const aviso = esperar(ana, 'sala:presencia');
  const luis2 = await crear('luis');
  const res = await unir(luis2);
  assert.equal(res.data.participantes.length, 2);
  const presencia = await aviso;
  assert.equal(presencia.cantidad, 2);
  assert.equal(presencia.cambio, undefined);
});
test('al salir los demás reciben el aviso con el nombre', async () => {
  const ana = await crear('anfitrion'); await unir(ana);
  const luis = await crear('luis'); await unir(luis);
  const aviso = esperar(ana, 'sala:presencia');
  luis.emit('sala:salir', SALA);
  const presencia = await aviso;
  assert.equal(presencia.cantidad, 1);
  assert.deepEqual(presencia.cambio, { tipo: 'salio', nombre: 'luis' });
});
test('si la sala se elimina en Firestore, los participantes reciben el aviso', async () => {
  const ana = await crear('anfitrion'); await unir(ana);
  const luis = await crear('luis'); await unir(luis);
  const avisos = Promise.all([esperar(ana, 'sala:eliminada'), esperar(luis, 'sala:eliminada')]);
  delete salas[SALA];
  escuchas.filter((e) => e.id === SALA && !e.cerrada).forEach((e) => e.alRecibir(instantanea(SALA)));
  const [aviso] = await avisos;
  assert.equal(aviso.id, SALA);
  assert.ok(escuchas.filter((e) => e.id === SALA).every((e) => e.cerrada));
});
test('si cambia el nombre de la sala en Firestore, se avisa a los participantes', async () => {
  const luis = await crear('luis'); await unir(luis);
  const aviso = esperar(luis, 'sala:actualizada');
  salas[SALA].nombre = 'Nuevo nombre';
  escuchas.filter((e) => e.id === SALA && !e.cerrada).forEach((e) => e.alRecibir(instantanea(SALA)));
  assert.deepEqual(await aviso, { id: SALA, nombre: 'Nuevo nombre' });
});
test('al perder la conexión un momento, el cliente vuelve a su sala y sigue recibiendo mensajes', async () => {
  const ana = await crear('anfitrion'); await unir(ana);
  const luis = await crear('luis'); await unir(luis);
  const reconectado = new Promise((r) => luis.once('connect', r));
  luis.io.engine.close();
  await reconectado;
  assert.equal(luis.recovered, true);
  await new Promise((r) => setTimeout(r, 100));
  const recibido = esperar(luis, 'chat:mensaje');
  await new Promise((r) => ana.emit('chat:enviar', { id: SALA, texto: 'Sigues aquí' }, r));
  assert.equal((await recibido).texto, 'Sigues aquí');
});

const SIN_MEDIOS = { camara: 'no-disponible', microfono: 'inactivo' };
const SDP = 'v=0\r\ns=-\r\n';
const OFERTA = { type: 'offer', sdp: SDP };
const RESPUESTA = { type: 'answer', sdp: SDP };
const CANDIDATO = { type: 'candidate', candidate: {
  candidate: 'candidate:1 1 UDP 123 192.0.2.1 5000 typ host', sdpMid: '0', sdpMLineIndex: 0,
} };
const acuse = (cliente, evento, payload) => cliente.timeout(2000).emitWithAck(evento, payload);
const iniciar = (cliente, salaId = SALA) => acuse(cliente, 'av:iniciar', { salaId, medios: SIN_MEDIOS });
const identidad = (inicio) => ({ salaId: inicio.estado.salaId, conexionAvId: inicio.conexionAvId });
const solicitud = (origen, destino, parId, senal, secuencia = 1) =>
  ({ ...identidad(origen), destinoAvId: destino.conexionAvId, parId, secuencia, senal });

async function dosPares() {
  const ana = await crear('anfitrion');
  const luis = await crear('luis');
  await Promise.all([unir(ana), unir(luis)]);
  const a = (await iniciar(ana)).data;
  const b = (await iniciar(luis)).data;
  assert.ok(a && b);
  return { ana, luis, a, b, parId: b.estado.pares[0].parId };
}

test('AV requiere pertenencia, vigencia y configuración ICE disponible', async () => {
  const ana = await crear('anfitrion');
  assert.equal((await iniciar(ana)).codigo, 'FUERA_DE_SALA');
  await unir(ana);
  iceDisponible = false;
  assert.equal((await iniciar(ana)).codigo, 'ICE_NO_DISPONIBLE');
  assert.equal((await acuse(ana, 'chat:enviar', { id: SALA, texto: 'El chat sigue activo' })).ok, true);
  io.sockets.sockets.get(ana.id).data.exp = 0;
  assert.equal((await iniciar(ana)).codigo, 'SESION_EXPIRADA');
});

test('alta idempotente sin pistas y exclusión por UID entre pestañas', async () => {
  const ana = await crear('anfitrion');
  const otra = await crear('anfitrion');
  await Promise.all([unir(ana), unir(otra)]);
  const respuestas = await Promise.all([iniciar(ana), iniciar(ana)]);
  assert.ok(respuestas.every((r) => r.ok));
  const [a, repetida] = respuestas.map((r) => r.data);
  assert.equal(a.conexionAvId, repetida.conexionAvId);
  assert.deepEqual(a.estado.participantes[0].medios, SIN_MEDIOS);
  assert.equal((await iniciar(otra)).codigo, 'AV_YA_ACTIVO');
  assert.equal((await acuse(otra, 'chat:enviar', { id: SALA, texto: 'Otra pestaña' })).ok, true);
  assert.equal((await acuse(ana, 'av:detener', identidad(a))).ok, true);
  assert.equal((await acuse(ana, 'av:detener', identidad(a))).ok, true);
  assert.notEqual((await iniciar(otra)).data.conexionAvId, a.conexionAvId);
});

test('altas concurrentes forman exactamente seis pares compartidos, con iniciador único', async () => {
  const cuatro = await Promise.all(['anfitrion', 'luis', 'zoe', 'mario'].map(crear));
  await Promise.all(cuatro.map((cliente) => unir(cliente)));
  const altas = await Promise.all(cuatro.map((cliente) => iniciar(cliente)));
  assert.ok(altas.every((r) => r.ok));
  assert.deepEqual(altas.map((r) => r.data.estado.pares.length).sort(), [0, 1, 2, 3]);
  const actuales = await Promise.all(cuatro.map((cliente) => iniciar(cliente)));
  const pares = new Map();
  for (const { data } of actuales) {
    assert.equal(data.estado.pares.length, 3);
    assert.equal(data.estado.participantes.length, 4);
    for (const par of data.estado.pares) {
      const lados = pares.get(par.parId) ?? [];
      lados.push({ propio: data.conexionAvId, ...par });
      pares.set(par.parId, lados);
    }
  }
  assert.equal(pares.size, 6);
  for (const [primero, segundo] of pares.values()) {
    assert.equal(primero.remotoAvId, segundo.propio);
    assert.equal(segundo.remotoAvId, primero.propio);
    assert.equal(primero.iniciadorAvId, segundo.iniciadorAvId);
    assert.ok([primero.propio, segundo.propio].includes(primero.iniciadorAvId));
  }
});

test('oferta, respuesta y candidato llegan al par con acuse del receptor y sin replay', async () => {
  const { ana, luis, a, b, parId } = await dosPares();
  const ajeno = await crear('zoe');
  await unir(ajeno, OTRA);
  await iniciar(ajeno, OTRA);
  const adaptar = io.sockets.adapter;
  const historial = adaptar.packets.filter((p) => p.data[0] === 'av:senal').length;
  const sinDifusion = silencio(ajeno, 'av:senal');
  for (const [emite, recibe, origen, destino, senal, secuencia] of [
    [ana, luis, a, b, OFERTA, 1], [luis, ana, b, a, RESPUESTA, 1], [ana, luis, a, b, CANDIDATO, 2],
  ]) {
    const recibido = esperar(recibe, 'av:senal');
    const payload = solicitud(origen, destino, parId, senal, secuencia);
    assert.deepEqual(await acuse(emite, 'av:senal', payload), { ok: true, data: { aceptada: true, recibida: true } });
    const { conexionAvId: origenAvId, ...resto } = payload;
    assert.deepEqual(await recibido, { ...resto, origenAvId });
  }
  assert.equal(adaptar.packets.filter((p) => p.data[0] === 'av:senal').length, historial);
  await sinDifusion;
});

test('señales inválidas o dirigidas fuera del par se rechazan sin revelar destinos', async () => {
  const { ana, luis, a, b, parId } = await dosPares();
  const zoe = await crear('zoe');
  await unir(zoe, OTRA);
  const z = (await iniciar(zoe, OTRA)).data;
  const desconocido = 'ddfcc635-e04a-41d2-94b0-445e938cfc2e';
  const oferta = solicitud(a, b, parId, OFERTA);
  assert.equal((await acuse(luis, 'av:senal', solicitud(b, a, parId, OFERTA))).codigo, 'SENAL_INVALIDA');
  assert.equal((await acuse(luis, 'av:senal', solicitud(b, a, parId, RESPUESTA))).codigo, 'SENAL_INVALIDA');
  for (const datos of [
    { ...oferta, destinoAvId: desconocido }, { ...oferta, destinoAvId: z.conexionAvId }, { ...oferta, parId: desconocido },
  ]) assert.equal((await acuse(ana, 'av:senal', datos)).codigo, 'DESTINO_NO_DISPONIBLE');
  assert.equal((await acuse(luis, 'av:senal', oferta)).codigo, 'CONEXION_OBSOLETA');
  for (const datos of [
    { ...oferta, origenAvId: b.conexionAvId }, { ...oferta, secuencia: -1 },
    { ...oferta, senal: { type: 'renegotiate' } }, { ...oferta, senal: { type: 'offer', sdp: 'x' } },
    { ...oferta, senal: { type: 'offer', sdp: SDP + 'x'.repeat(65536) } },
  ]) assert.equal((await acuse(ana, 'av:senal', datos)).codigo, 'SENAL_INVALIDA');
  const recibida = esperar(luis, 'av:senal');
  assert.equal((await acuse(ana, 'av:senal', oferta)).ok, true);
  await recibida;
  assert.equal((await acuse(ana, 'av:senal', oferta)).codigo, 'CONEXION_OBSOLETA');
});

test('medios, salida y desconexión actualizan snapshots y retiran pares', async () => {
  const { ana, luis, b } = await dosPares();
  let aviso = esperar(ana, 'av:estado-sala');
  const medios = { camara: 'inactivo', microfono: 'activo' };
  const cambio = await acuse(luis, 'av:medios', { ...identidad(b), medios });
  assert.equal((await aviso).revision, cambio.data.revision);
  aviso = esperar(ana, 'av:estado-sala');
  await acuse(luis, 'sala:salir', SALA);
  assert.deepEqual((await aviso).pares, []);
  await unir(luis);
  const nuevo = (await iniciar(luis)).data;
  assert.notEqual(nuevo.conexionAvId, b.conexionAvId);
  aviso = esperar(ana, 'av:estado-sala');
  luis.close();
  assert.deepEqual((await aviso).pares, []);
});

test('publica el estado de presentación sin recrear pares y lo incluye al entrar tarde', async () => {
  const { ana, luis, b, parId } = await dosPares();
  const estadoDeLuis = (estado) => estado.participantes.find(
    (participante) => participante.conexionAvId === b.conexionAvId,
  ).medios;
  const medios = { camara: 'inactivo', microfono: 'activo' };

  const invalido = await acuse(luis, 'av:medios', { ...identidad(b), medios: { ...medios, presentando: 'sí' } });
  assert.equal(invalido.codigo, 'SENAL_INVALIDA');

  let aviso = esperar(ana, 'av:estado-sala');
  const inicio = await acuse(luis, 'av:medios', { ...identidad(b), medios: { ...medios, presentando: true } });
  assert.equal(inicio.ok, true);
  const actual = await aviso;
  assert.equal(estadoDeLuis(actual).presentando, true);
  assert.equal(actual.pares[0].parId, parId);

  const zoe = await crear('zoe');
  await unir(zoe);
  const ingreso = await iniciar(zoe);
  assert.equal(ingreso.ok, true);
  assert.equal(estadoDeLuis(ingreso.data.estado).presentando, true);

  aviso = esperar(ana, 'av:estado-sala');
  const fin = await acuse(luis, 'av:medios', { ...identidad(b), medios: { ...medios, presentando: false } });
  assert.equal(fin.ok, true);
  assert.deepEqual(estadoDeLuis(await aviso), medios);
});

test('la recuperación del mismo Socket ID exige una generación AV nueva', async () => {
  const { ana, luis, a, b, parId } = await dosPares();
  const socketId = luis.id;
  const aviso = esperar(ana, 'av:estado-sala');
  const reconectado = esperar(luis, 'connect');
  luis.io.engine.close();
  assert.deepEqual((await aviso).pares, []);
  await reconectado;
  assert.equal(luis.recovered, true);
  assert.equal(luis.id, socketId);
  assert.equal((await iniciar(luis)).codigo, 'FUERA_DE_SALA');
  await unir(luis);
  const nuevo = (await iniciar(luis)).data;
  assert.notEqual(nuevo.conexionAvId, b.conexionAvId);
  assert.equal((await acuse(luis, 'av:senal', solicitud(b, a, parId, CANDIDATO))).codigo, 'CONEXION_OBSOLETA');
  assert.equal((await acuse(ana, 'av:senal', solicitud(a, b, parId, OFERTA))).codigo, 'DESTINO_NO_DISPONIBLE');
});

test('eliminar sala finaliza AV y rechaza un alta concurrente con lectura anterior', async () => {
  const { ana, luis } = await dosPares();
  const zoe = await crear('zoe');
  await unir(zoe);
  let liberar, lectura;
  const iniciada = new Promise((r) => { lectura = r; });
  const espera = new Promise((r) => { liberar = r; });
  demorarLectura = async (snapshots) => { lectura(); await espera; return snapshots; };
  const entrada = iniciar(zoe);
  await iniciada;
  const finalizados = [esperar(ana, 'av:finalizado'), esperar(luis, 'av:finalizado')];
  delete salas[SALA];
  escuchas.filter((e) => e.id === SALA && !e.cerrada).forEach((e) => e.alRecibir(instantanea(SALA)));
  liberar();
  assert.equal((await entrada).codigo, 'FUERA_DE_SALA');
  assert.ok((await Promise.all(finalizados)).every((e) => e.motivo === 'sala-eliminada'));
});

test('el vencimiento de sesión retira AV y notifica al propietario y a su par', async () => {
  const { ana, luis, b } = await dosPares();
  await acuse(luis, 'av:detener', identidad(b));
  io.sockets.sockets.get(luis.id).data.exp = (Date.now() + 500) / 1000;
  const alta = await iniciar(luis);
  assert.equal(alta.ok, true);
  const finalizado = esperar(luis, 'av:finalizado');
  const actualizado = esperar(ana, 'av:estado-sala');
  assert.equal((await finalizado).motivo, 'sesion-expirada');
  assert.deepEqual((await actualizado).pares, []);
});

test('limitar solicitudes AV deja disponible el chat', async () => {
  const ana = await crear('anfitrion');
  await unir(ana);
  for (let i = 0; i < 10; i++) assert.equal((await iniciar(ana)).ok, true);
  assert.equal((await iniciar(ana)).codigo, 'LIMITE_EXCEDIDO');
  assert.equal((await acuse(ana, 'chat:enviar', { id: SALA, texto: 'Independiente de AV' })).ok, true);
});

test('presencia y AV comparten un ID por cuenta y sala incluso con nombres iguales', async () => {
  usuarios.zoe = usuarios.luis;
  try {
    const [luis, zoe, pestaña] = await Promise.all([crear('luis'), crear('zoe'), crear('luis')]);
    await unir(luis);
    await unir(zoe);
    const { data: presencia } = await unir(pestaña);
    assert.equal(presencia.participantes.length, 2);
    assert.equal(new Set(presencia.participantes.map((p) => p.participanteId)).size, 2);
    const alta = (await iniciar(luis)).data;
    const propio = alta.estado.participantes[0];
    assert.ok(presencia.participantes.some((p) => p.participanteId === propio.participanteId));
    const { data: otra } = await unir(luis, OTRA);
    assert.notEqual(otra.participantes[0].participanteId, propio.participanteId);
    assert.equal('uid' in propio, false);
  } finally {
    usuarios.zoe = 'zoe';
  }
});

test('timeout de entrega consume la secuencia y una generación nueva puede negociar', async () => {
  const { ana, luis, a, b, parId } = await dosPares();
  const sinAcuse = new Promise((r) => luis.once('av:senal', r));
  const oferta = solicitud(a, b, parId, OFERTA);
  const envio = ana.timeout(3500).emitWithAck('av:senal', oferta);
  await sinAcuse;
  assert.equal((await envio).codigo, 'ENTREGA_NO_CONFIRMADA');
  assert.equal((await acuse(ana, 'av:senal', oferta)).codigo, 'CONEXION_OBSOLETA');
  await acuse(ana, 'av:detener', identidad(a));
  const nueva = (await iniciar(ana)).data;
  const nuevoPar = nueva.estado.pares[0];
  assert.notEqual(nuevoPar.parId, parId);
  const recibida = esperar(ana, 'av:senal');
  assert.equal((await acuse(luis, 'av:senal', solicitud(b, nueva, nuevoPar.parId, OFERTA))).ok, true);
  await recibida;
});

test('un destino expirado no recibe la señal ni el emisor un error que revele identidad', async () => {
  const { ana, luis, a, b, parId } = await dosPares();
  io.sockets.sockets.get(luis.id).data.exp = 0;
  const noRecibe = silencio(luis, 'av:senal', 100);
  assert.equal((await acuse(ana, 'av:senal', solicitud(a, b, parId, OFERTA))).codigo, 'DESTINO_NO_DISPONIBLE');
  await noRecibe;
});

test('la desconexión durante el alta no bloquea una conexión nueva del mismo UID', async () => {
  const primera = await crear('zoe');
  await unir(primera);
  let liberar, lectura;
  const iniciada = new Promise((r) => { lectura = r; });
  const espera = new Promise((r) => { liberar = r; });
  demorarLectura = async (snapshots) => { lectura(); await espera; return snapshots; };
  const altaVieja = iniciar(primera);
  const finAlta = assert.rejects(altaVieja);
  await iniciada;
  const socket = io.sockets.sockets.get(primera.id);
  const desconectado = new Promise((r) => socket.once('disconnect', r));
  primera.disconnect();
  await desconectado;
  demorarLectura = undefined;
  liberar();
  const nueva = await crear('zoe');
  assert.notEqual(nueva.id, socket.id);
  await unir(nueva);
  const alta = await iniciar(nueva);
  assert.equal(alta.ok, true);
  assert.deepEqual(alta.data.estado.pares, []);
  assert.equal(alta.data.estado.participantes.length, 1);
  await finAlta;
});

test('el snapshot idempotente recupera revisiones y los medios viejos no alteran un alta nueva', async () => {
  const { ana, luis, a, b } = await dosPares();
  const medios = { camara: 'activo', microfono: 'no-disponible' };
  const actualizacion = { ...identidad(b), medios };
  assert.equal((await acuse(ana, 'av:medios', actualizacion)).codigo, 'CONEXION_OBSOLETA');
  const cambio = await acuse(luis, 'av:medios', actualizacion);
  assert.deepEqual(await acuse(luis, 'av:medios', actualizacion), cambio);
  const { data: snapshot } = await iniciar(ana);
  assert.equal(snapshot.estado.revision, cambio.data.revision);
  assert.deepEqual(snapshot.estado.participantes.find((p) => p.conexionAvId === b.conexionAvId).medios, medios);
  assert.equal(snapshot.conexionAvId, a.conexionAvId);
  await acuse(luis, 'av:detener', identidad(b));
  const { data: nueva } = await iniciar(luis);
  assert.equal((await acuse(luis, 'av:medios', actualizacion)).codigo, 'CONEXION_OBSOLETA');
  assert.deepEqual(nueva.estado.participantes.find((p) => p.conexionAvId === nueva.conexionAvId).medios, SIN_MEDIOS);
});

test('el límite de altas por UID se comparte entre sockets y no afecta al chat', async () => {
  const pestañas = await Promise.all([crear('luis'), crear('luis'), crear('luis')]);
  await Promise.all(pestañas.map((p) => unir(p)));
  for (const p of pestañas.slice(0, 2)) {
    for (let i = 0; i < 10; i++) await iniciar(p);
  }
  assert.equal((await iniciar(pestañas[2])).codigo, 'LIMITE_EXCEDIDO');
  assert.equal((await acuse(pestañas[2], 'chat:enviar', { id: SALA, texto: 'Chat disponible' })).ok, true);
});

test('cuatro altas y bajas en orden mixto liberan todos los pares y reinician la revisión', async () => {
  const clientesAv = await Promise.all(['anfitrion', 'luis', 'zoe', 'mario'].map(crear));
  await Promise.all(clientesAv.map((p) => unir(p)));
  const altas = await Promise.all(clientesAv.map(async (p) => (await iniciar(p)).data));
  for (const [indice, restantes] of [[1, 3], [3, 2], [2, 1]]) {
    const aviso = esperar(clientesAv[0], 'av:estado-sala');
    await acuse(clientesAv[indice], 'av:detener', identidad(altas[indice]));
    const snapshot = await aviso;
    assert.equal(snapshot.participantes.length, restantes);
    assert.equal(snapshot.pares.length, restantes - 1);
  }
  await acuse(clientesAv[0], 'av:detener', identidad(altas[0]));
  const { data: nueva } = await iniciar(clientesAv[0]);
  assert.equal(nueva.estado.revision, 1);
  assert.deepEqual(nueva.estado.pares, []);
  assert.notEqual(nueva.conexionAvId, altas[0].conexionAvId);
});

test('un acuse inválido no confirma la entrega y desconectar invalida un candidato en vuelo', async () => {
  const { ana, luis, a, b, parId } = await dosPares();
  luis.once('av:senal', (_datos, confirmar) => confirmar({ recibida: 'sí' }));
  assert.equal((await acuse(ana, 'av:senal', solicitud(a, b, parId, OFERTA))).codigo, 'ENTREGA_NO_CONFIRMADA');
  const recibido = new Promise((r) => luis.once('av:senal', r));
  const estado = esperar(ana, 'av:estado-sala');
  const envio = ana.timeout(3500).emitWithAck('av:senal', solicitud(a, b, parId, CANDIDATO, 2));
  await recibido;
  luis.close();
  assert.deepEqual((await estado).pares, []);
  assert.equal((await envio).codigo, 'CONEXION_OBSOLETA');
});

test('recuperar el transporte con otro UID no autoriza la sesión anterior', async () => {
  const { luis, b } = await dosPares();
  luis.auth = { token: 'zoe' };
  const error = esperar(luis, 'connect_error');
  luis.io.engine.close();
  assert.match((await error).message, /recuperación pertenece a otra sesión/);
  assert.equal(luis.connected, false);
  const nuevo = await crear('luis');
  await unir(nuevo);
  const alta = await iniciar(nuevo);
  assert.equal(alta.ok, true);
  assert.notEqual(alta.data.conexionAvId, b.conexionAvId);
});

test('ICE requiere ingreso confirmado y errores del proveedor se convierten en un acuse genérico', async () => {
  const ana = await crear('anfitrion');
  let llamadas = 0;
  proveedorPrueba = () => { llamadas++; throw new Error('fixture-privado'); };
  assert.equal((await iniciar(ana)).codigo, 'FUERA_DE_SALA');
  assert.equal(llamadas, 0);
  await unir(ana);
  const error = await iniciar(ana);
  assert.equal(error.codigo, 'ICE_NO_DISPONIBLE');
  assert.equal(JSON.stringify(error).includes('fixture-privado'), false);
  assert.equal(llamadas, 1);
  proveedorPrueba = () => ({ modo: 'inesperado', iceServers: [] });
  assert.equal((await iniciar(ana)).codigo, 'ICE_NO_DISPONIBLE');
  assert.equal((await acuse(ana, 'chat:enviar', { id: SALA, texto: 'Chat disponible' })).ok, true);
});

test('ICE se entrega solo en acuse y un alta idempotente revalida vigencia', async () => {
  const [ana, luis] = await Promise.all([crear('anfitrion'), crear('luis')]);
  await Promise.all([unir(ana), unir(luis)]);
  let vencimiento = Date.now() - 1;
  let credential = 'fixture-primera';
  proveedorPrueba = () => ({
    modo: 'stun-turn', expiraEn: new Date(vencimiento).toISOString(),
    iceServers: [{ urls: ['turn:turn.example.test'], username: 'fixture', credential }],
  });
  assert.equal((await iniciar(ana)).codigo, 'ICE_NO_DISPONIBLE');
  vencimiento = Date.now() + 60_000;
  const aviso = esperar(ana, 'av:estado-sala');
  const [a, b] = await Promise.all([iniciar(ana), iniciar(luis)]);
  assert.ok(a.ok && b.ok);
  assert.equal(a.data.ice.iceServers[0].credential, credential);
  const estado = await aviso;
  assert.equal(JSON.stringify(estado).includes(credential), false);
  assert.equal(io.sockets.adapter.packets.some((p) => JSON.stringify(p.data).includes(credential)), false);
  vencimiento = Date.now() - 1;
  assert.equal((await iniciar(ana)).codigo, 'ICE_NO_DISPONIBLE');
  vencimiento = Date.now() + 120_000;
  credential = 'fixture-renovada';
  const nueva = await iniciar(ana);
  assert.equal(nueva.data.conexionAvId, a.data.conexionAvId);
  assert.equal(nueva.data.ice.iceServers[0].credential, credential);
  assert.equal(nueva.data.estado.pares.length, 1);
});

test('chat limita ráfagas por UID entre sockets sin persistir ni emitir el mensaje bloqueado', async () => {
 const a=await crear('anfitrion');const b=await crear('anfitrion');const otro=await crear('luis');
 await unir(a);await unir(b);await unir(otro);
 const enviar=(c)=>new Promise(resolve=>c.emit('chat:enviar',{id:SALA,texto:'Hola'},resolve));
 for(let i=0;i<20;i++) assert.equal((await enviar(i%2?a:b)).ok,true);
 assert.equal((await enviar(b)).ok,false);assert.equal(mensajes.length,20);
 assert.equal((await enviar(otro)).ok,true);assert.equal(mensajes.length,21);
});
