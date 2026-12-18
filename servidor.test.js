import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { crear, LIMITES } from './servidor.js';

const ABRE = '2026-12-25T00:00:00-06:00';
const REGALO = { de: ' Ana ', mensaje: 'Secreto <b>x</b>', forma: 'cubo', papel: 'liso', color: 'rojo', cinta: 'dorado' };

// Con PRUEBA_TURSO=<url> las mismas pruebas corren contra un servidor Turso (libsql), vaciado antes de cada una.
const TURSO = process.env.PRUEBA_TURSO;
async function vaciarTurso() {
  const { createClient } = await import('@libsql/client/web');
  const cliente = createClient({ url: TURSO });
  await cliente.executeMultiple('DROP TABLE IF EXISTS regalos; DROP TABLE IF EXISTS arboles; DROP TABLE IF EXISTS limites;');
  cliente.close();
}

async function conServidor(opciones, prueba) {
  if (TURSO && !opciones.archivo) await vaciarTurso();
  const servidor = crear({ archivo: ':memory:', abre: ABRE, ...(TURSO && !opciones.archivo && { turso: { url: TURSO } }), ...opciones });
  await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const enviar = (ruta, datos, tipo = 'application/json') =>
    fetch(base + ruta, { method: 'POST', headers: { 'content-type': tipo }, body: JSON.stringify(datos) });
  const plantar = async (nombre = 'Ana') => (await enviar('/api/arboles', { nombre, tono: 'pino' })).json();
  const ver = async (codigo, clave) =>
    (await fetch(`${base}/api/arboles/${codigo}`, { headers: clave ? { authorization: `Bearer ${clave}` } : {} })).json();
  try { await prueba({ base, enviar, plantar, ver }); }
  finally { servidor.closeAllConnections(); await new Promise((listo) => servidor.close(listo)); }
}

test('solo quien tiene la clave lee los mensajes, y solo desde la hora de apertura', async () => {
  let hora = Date.parse(ABRE) - 1;
  await conServidor({ ahora: () => hora }, async ({ enviar, plantar, ver }) => {
    const ana = await plantar('Ana'), luis = await plantar('Luis');
    assert.equal((await enviar(`/api/arboles/${ana.codigo}/regalos`, REGALO)).status, 201);
    const caja = [{ id: 1, forma: 'cubo', papel: 'liso', color: 'rojo', cinta: 'dorado', mono: 'clasico', etiqueta: false }];

    const antes = await ver(ana.codigo, ana.clave);
    assert.deepEqual([antes.abierto, antes.propio, antes.nombre, antes.tono], [false, true, 'Ana', 'pino']);
    assert.deepEqual(antes.regalos, caja);

    hora += 1;
    for (const clave of [undefined, luis.clave, 'undefined']) {
      const ajeno = await ver(ana.codigo, clave);
      assert.equal(ajeno.propio, false);
      assert.deepEqual(ajeno.regalos, caja);
    }
    const suyo = await ver(ana.codigo, ana.clave);
    assert.deepEqual([suyo.regalos[0].de, suyo.regalos[0].mensaje], ['Ana', REGALO.mensaje]);
    assert.deepEqual((await ver(luis.codigo, luis.clave)).regalos, []);
  });
});

test('la clave recupera el árbol aunque se escriba sin guiones o en mayúsculas', async () => {
  await conServidor({}, async ({ enviar, plantar }) => {
    const { codigo, clave } = await plantar();
    for (const escrita of [clave, clave.replaceAll('-', ''), ` ${clave.toUpperCase()} `])
      assert.deepEqual(await (await enviar('/api/entrar', { clave: escrita })).json(), { codigo });
    for (const mala of ['', 'zzzz', null, codigo]) assert.equal((await enviar('/api/entrar', { clave: mala })).status, 404);
  });
});

test('rechaza datos inválidos sin guardarlos', async () => {
  await conServidor({}, async ({ enviar, plantar, ver }) => {
    for (const malo of [{ nombre: ' ', tono: 'pino' }, { nombre: 'a'.repeat(41), tono: 'pino' }, { nombre: 'Ana', tono: 'toString' }, { nombre: 'Ana', tono: '#12345' }, { nombre: 'Ana', tono: 'red' }, null])
      assert.equal((await enviar('/api/arboles', malo)).status, 400);
    const { codigo } = await plantar(), ruta = `/api/arboles/${codigo}/regalos`;
    for (const cambio of [{ de: ' ' }, { mensaje: '' }, { mensaje: 'a'.repeat(1001) }, { de: 5 }, { color: 'toString' }, { forma: null }])
      assert.equal((await enviar(ruta, { ...REGALO, ...cambio })).status, 400, JSON.stringify(cambio).slice(0, 40));
    assert.equal((await enviar(ruta, null)).status, 400);
    assert.equal((await enviar(ruta, REGALO, 'text/plain')).status, 415);
    assert.equal((await enviar(ruta, { ...REGALO, mensaje: 'a'.repeat(500_000) })).status, 413);
    assert.equal((await enviar('/api/arboles/noexiste/regalos', REGALO)).status, 404);
    assert.equal((await ver(codigo)).regalos.length, 0);
  });
});

test('los regalos de la primera versión pasan a un árbol propio', async (t) => {
  const carpeta = mkdtempSync(join(tmpdir(), 'regalos-')), archivo = join(carpeta, 'r.db');
  const registro = t.mock.method(console, 'log', () => {});
  try {
    const vieja = new DatabaseSync(archivo);
    vieja.exec(`CREATE TABLE regalos (id INTEGER PRIMARY KEY, de TEXT NOT NULL, mensaje TEXT NOT NULL, forma TEXT NOT NULL,
      papel TEXT NOT NULL, color TEXT NOT NULL, cinta TEXT NOT NULL, creado TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      INSERT INTO regalos (de, mensaje, forma, papel, color, cinta) VALUES ('Eva', 'Hola', 'cubo', 'liso', 'rojo', 'dorado')`);
    vieja.close();
    let acceso;
    const abierto = { archivo, ahora: () => Date.parse(ABRE) };
    await conServidor(abierto, async ({ ver }) => {
      acceso = registro.mock.calls[0].arguments[0].match(/\/a\/(\w+) .*: (\S+)$/);
      assert.equal((await ver(acceso[1], acceso[2])).regalos[0].mensaje, 'Hola');
    });
    // Un segundo arranque conserva todo y no vuelve a migrar.
    await conServidor(abierto, async ({ ver }) => { assert.equal((await ver(acceso[1], acceso[2])).regalos[0].de, 'Eva'); });
    assert.equal(registro.mock.callCount(), 1);
  } finally { rmSync(carpeta, { recursive: true }); }
});

test('sirve la página de cada árbol, pero nada fuera de public', async () => {
  await conServidor({}, async ({ base }) => {
    for (const ruta of ['/..%2fservidor.js', '/vendor/..%2f..%2fservidor.js', '/servidor.js', '/a/b/c'])
      assert.equal((await fetch(base + ruta)).status, 404, ruta);
    assert.equal((await fetch(`${base}/%`)).status, 400);
    for (const ruta of ['/', '/a/abc']) assert.match((await fetch(base + ruta)).headers.get('content-type'), /html/);
  });
});

test('una fecha de apertura inválida impide arrancar', () => {
  assert.throws(() => crear({ archivo: ':memory:', abre: 'navidad' }), /ABRE/);
});

test('guarda un color de árbol elegido en la rueda', async () => {
  await conServidor({}, async ({ enviar, ver }) => {
    const nuevo = await (await enviar('/api/arboles', { nombre: 'Ana', tono: '#A1B2C3' })).json();
    assert.equal((await ver(nuevo.codigo)).tono, '#a1b2c3');
  });
});

test('el árbol guarda su decoración y solo quien tiene la clave la cambia', async () => {
  await conServidor({}, async ({ base, enviar, plantar, ver }) => {
    const deco = { forma: 'frondoso', adornos: ['estrella', 'copo'], colores: 'vino', textura: 'algodon', luces: 'propio', luz: '#FF00AA', intensidad: 60,
      punta: 'mono', guirnalda: 'perlas', nieve: true, fondo: 'pueblo' };
    const nuevo = await (await enviar('/api/arboles', { nombre: 'Ana', tono: 'pino', decoracion: deco })).json();
    assert.deepEqual((await ver(nuevo.codigo)).decoracion, { ...deco, luz: '#ff00aa' });
    assert.deepEqual((await ver((await plantar()).codigo)).decoracion, {});   // sin decoración: la de por defecto

    const cambiar = (datos, clave) => fetch(`${base}/api/arboles/${nuevo.codigo}/decoracion`, {
      method: 'POST', body: JSON.stringify(datos),
      headers: { 'content-type': 'application/json', ...(clave && { authorization: `Bearer ${clave}` }) },
    });
    const otra = { ...deco, luces: 'navidad', adornos: ['campana'] };
    assert.equal((await cambiar({ tono: '#112233', decoracion: otra })).status, 403);
    assert.equal((await cambiar({ tono: '#112233', decoracion: otra }, 'nada')).status, 403);
    assert.equal((await cambiar({ tono: '#112233', decoracion: otra }, nuevo.clave)).status, 200);
    const visto = await ver(nuevo.codigo);
    assert.deepEqual([visto.tono, visto.decoracion.luces, visto.decoracion.adornos], ['#112233', 'navidad', ['campana']]);

    for (const mala of [null, [], { ...deco, adornos: [] }, { ...deco, textura: 'toString' }, { ...deco, luz: 'rojo' },
      { ...deco, nieve: 'si' }, { ...deco, adornos: ['esfera', 'pino'] }, { ...deco, intensidad: 500 }, { ...deco, intensidad: '90' },
      { ...deco, colores: 'arcoiris' }, { ...deco, fondo: 'luna' }])
      assert.equal((await cambiar({ tono: 'pino', decoracion: mala }, nuevo.clave)).status, 400, JSON.stringify(mala));
    assert.equal((await enviar('/api/arboles', { nombre: 'Ana', tono: 'pino', decoracion: { ...deco, forma: 'x' } })).status, 400);
  });
});

test('regalos con color propio, moño, etiqueta y dibujo; el dibujo solo lo ve quien tiene la clave', async () => {
  let hora = Date.parse(ABRE) - 1;
  await conServidor({ ahora: () => hora }, async ({ base, enviar, plantar, ver }) => {
    const ana = await plantar('Ana'), ruta = `/api/arboles/${ana.codigo}/regalos`;
    const png = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString('base64');
    const extra = { color: '#AA00FF', cinta: '#ffffff', mono: 'roseta', etiqueta: true, papel: 'copos' };
    assert.equal((await enviar(ruta, { ...REGALO, ...extra, mensaje: '', dibujo: png })).status, 201);   // solo dibujo
    assert.equal((await enviar(ruta, { ...REGALO, mensaje: '' })).status, 400);                            // ni mensaje ni dibujo
    for (const malo of ['data:image/png;base64,AAAA', 'data:image/svg+xml;base64,PHN2Zz4=', 'javascript:alert(1)', 'data:image/png;base64,' + 'A'.repeat(310_000)])
      assert.equal((await enviar(ruta, { ...REGALO, dibujo: malo })).status, 400, malo.slice(0, 30));
    for (const cambio of [{ mono: 'toString' }, { color: '#12345' }, { cinta: 'rgb(0,0,0)' }])
      assert.equal((await enviar(ruta, { ...REGALO, ...cambio })).status, 400, JSON.stringify(cambio));
    const publico = (await ver(ana.codigo)).regalos[0];
    assert.deepEqual(publico, { id: 1, forma: 'cubo', papel: 'copos', color: '#aa00ff', cinta: '#ffffff', mono: 'roseta', etiqueta: true });
    hora += 1;
    assert.equal((await ver(ana.codigo, ana.clave)).regalos[0].dibujo, true);
    assert.equal((await ver(ana.codigo)).regalos[0].dibujo, undefined);
    const imagen = (clave) => fetch(`${base}/api/arboles/${ana.codigo}/regalos/1/dibujo`, { headers: clave ? { authorization: `Bearer ${clave}` } : {} });
    const propia = await imagen(ana.clave);
    assert.equal(propia.headers.get('content-type'), 'image/png');
    assert.equal(Buffer.from(await propia.arrayBuffer()).toString('base64'), png.split(',')[1]);
    assert.equal((await imagen()).status, 403);
    assert.equal((await fetch(`${base}/api/arboles/${ana.codigo}/regalos/2/dibujo`, { headers: { authorization: `Bearer ${ana.clave}` } })).status, 404);
  });
});

test('limita por persona, comprime la página y respalda la base', async () => {
  const limites = { ...LIMITES, arboles: [2, 60_000] };
  await conServidor({ limites }, async ({ base, enviar, plantar }) => {
    await plantar(); await plantar();
    const tercero = await enviar('/api/arboles', { nombre: 'Ana', tono: 'pino' });
    assert.equal(tercero.status, 429);
    assert.ok(Number(tercero.headers.get('retry-after')) > 0);

    const pagina = await fetch(base + '/', { headers: { 'accept-encoding': 'br' } });
    assert.equal(pagina.headers.get('content-encoding'), 'br');
    const etag = pagina.headers.get('etag');
    assert.equal((await fetch(base + '/', { headers: { 'if-none-match': etag } })).status, 304);
  });

  const carpeta = mkdtempSync(join(tmpdir(), 'regalos-'));
  try {
    const servidor = crear({ archivo: join(carpeta, 'regalos.db'), abre: ABRE });
    for (let i = 0; i < 3; i++) await servidor.respaldar(join(carpeta, 'respaldos'), 2);
    const copias = readdirSync(join(carpeta, 'respaldos'));
    assert.equal(copias.length, 2);
    const copia = new DatabaseSync(join(carpeta, 'respaldos', copias[0]));
    assert.ok(copia.prepare("SELECT name FROM sqlite_master WHERE name = 'regalos'").get());
    copia.close(); servidor.close();
  } finally { rmSync(carpeta, { recursive: true, force: true }); }
});
