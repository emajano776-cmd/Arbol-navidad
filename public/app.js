import {
  FORMAS, PAPELES, COLORES, CINTAS, MONOS, TONOS, MAX_NOMBRE, MAX_DE, MAX_MENSAJE, MAX_DIBUJO, colorDe,
  FORMAS_ARBOL, ADORNOS, TEXTURAS, LUCES, PUNTAS, GUIRNALDAS, COMBINACIONES, FONDOS, completarDecoracion, coloresDelArbol,
} from './catalogo.js';

const $ = (id) => document.getElementById(id);
const panel = $('panel'), lectura = $('lectura'), acceso = $('acceso'), entrar = $('entrar');
const formulario = $('formulario'), plantar = $('plantar');
const codigo = location.pathname.match(/^\/a\/([^/]+)$/)?.[1];
let arbol = null, escena = null, paso = 1;

// Los árboles creados o abiertos en este navegador: { codigo: { clave, nombre } }.
const LLAVERO = 'arboles-ania';
function llavero() {
  try { return JSON.parse(localStorage.getItem(LLAVERO)) ?? {}; } catch { return {}; }
}
function guardarClave(cod, datos) {
  const { [cod]: _, ...otros } = llavero();
  localStorage.setItem(LLAVERO, JSON.stringify({ ...otros, [cod]: datos }));   // el último usado queda al final
}

try {
  const { crearEscena } = await import('./escena.js');
  escena = crearEscena($('escena'), { alElegir: (id) => arbol?.abierto && arbol.propio && abrirLectura(id) });
} catch (error) {
  console.error('Sin escena 3D:', error);   // sin WebGL la página sigue sirviendo para dejar y leer regalos
}

function avisar(texto) {
  $('aviso').textContent = texto;
  clearTimeout(avisar.reloj);
  avisar.reloj = setTimeout(() => { $('aviso').textContent = ''; }, 5000);
}

async function pedir(ruta, datos, clave) {
  const opciones = datos
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(datos) }
    : { headers: clave ? { authorization: `Bearer ${clave}` } : {} };
  const respuesta = await fetch(ruta, opciones).catch(() => { throw new Error('No hay conexión con el servidor. Inténtalo otra vez.'); });
  const cuerpo = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw Object.assign(new Error(cuerpo.error ?? 'El servidor no respondió bien. Inténtalo otra vez.'), { estado: respuesta.status });
  return cuerpo;
}

// Envía un formulario mostrando el error dentro de él y sin permitir doble envío.
async function enviar(form, tarea) {
  const boton = form.querySelector('[type=submit]'), error = form.querySelector('.error');
  error.textContent = '';
  if (!form.reportValidity()) return;
  boton.disabled = true;
  try { await tarea(Object.fromEntries(new FormData(form))); }
  catch (e) { error.textContent = e.message; }
  finally { boton.disabled = false; }
}

/* ---------- Opciones con dibujo o color ---------- */
const DIBUJOS = {
  cubo: 'M5 10l10-5 10 5v11l-10 5-10-5zM5 10l10 5 10-5M15 15v11',
  alto: 'M9 6l6-3 6 3v18l-6 3-6-3zM9 6l6 3 6-3M15 9v18',
  plano: 'M3 14l12-6 12 6v4l-12 6-12-6zM3 14l12 6 12-6M15 20v4',
  redondo: 'M5 10c0-6 20-6 20 0v10c0 6-20 6-20 0zM5 10c0 6 20 6 20 0',
  clasico: 'M15 14c-3-5-10-7-10-2s7 3 10 2zM15 14c3-5 10-7 10-2s-7 3-10 2zM15 14l-4 10M15 14l4 10',
  roseta: 'M15 6a3 3 0 1 0 .01 0M8.5 11a3 3 0 1 0 .01 0M21.5 11a3 3 0 1 0 .01 0M10.5 19a3 3 0 1 0 .01 0M19.5 19a3 3 0 1 0 .01 0M15 12.5a2.5 2.5 0 1 0 .01 0',
  sencillo: 'M15 15c-4-3-10-4-10 0s6 3 10 0zM15 15c4-3 10-4 10 0s-6 3-10 0z',
  ninguno: 'M15 5a10 10 0 1 0 .01 0M8 22L22 8',
};
const lista = (clave) => ({ forma: FORMAS, papel: PAPELES, color: COLORES, cinta: CINTAS, mono: MONOS, tono: TONOS })[clave];
const COLOR_PROPIO = ['Color propio', 'conic-gradient(#ff4040, #ffc23d, #3fd36b, #3dffc0, #4a86ff, #c45cff, #ff4040)'];
for (const caja of document.querySelectorAll('[data-grupo]')) {
  const { grupo } = caja.dataset, muestras = caja.classList.contains('muestras');
  if (muestras) caja.querySelector('legend').append(document.createElement('span'));
  Object.entries(lista(grupo)).forEach(([clave, valor], i) => {
    const etiqueta = document.createElement('label'), radio = document.createElement('input');
    Object.assign(radio, { type: 'radio', name: grupo, value: clave, defaultChecked: i === 0 });
    etiqueta.append(radio);
    if (muestras) { radio.ariaLabel = valor[0]; etiqueta.title = valor[0]; etiqueta.style.setProperty('--muestra', valor[1]); }
    else if (grupo === 'forma' || grupo === 'mono') {
      etiqueta.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 30 30" aria-hidden="true"><path d="${DIBUJOS[clave]}"/></svg>`);
      etiqueta.append(valor);
    } else {
      const trozo = document.createElement('span'); trozo.className = `papel ${clave}`;
      etiqueta.append(trozo, valor);
    }
    caja.append(etiqueta);
  });
  // El papel y la cinta del regalo también admiten un color elegido en la rueda.
  if (grupo === 'color' || grupo === 'cinta') {
    const etiqueta = document.createElement('label'), radio = document.createElement('input');
    Object.assign(radio, { type: 'radio', name: grupo, value: 'propio', ariaLabel: COLOR_PROPIO[0] });
    etiqueta.title = COLOR_PROPIO[0]; etiqueta.style.setProperty('--muestra', COLOR_PROPIO[1]);
    etiqueta.append(radio); caja.append(etiqueta);
  }
}
function nombrarMuestras(form) {
  for (const caja of form.querySelectorAll('.muestras')) {
    const valor = form.elements[caja.dataset.grupo].value;
    caja.querySelector('legend span').textContent = valor === 'propio' ? COLOR_PROPIO[0] : lista(caja.dataset.grupo)[valor][0];
    const rueda = form.querySelector(`[data-rueda=${caja.dataset.grupo}]`);
    if (rueda) rueda.hidden = valor !== 'propio';
  }
}

/* ---------- Rueda de color del árbol ---------- */
// Modelo HSV: el ángulo es el tono, la distancia al centro la intensidad y la barra el brillo.
function hsvARgb(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255); };
  return [f(5), f(3), f(1)];
}
const hsvAHex = (h, s, v) => '#' + hsvARgb(h, s, v).map((x) => x.toString(16).padStart(2, '0')).join('');
function hexAHsv(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, v ? d / v : 0, v];
}
// Rueda dentro de un contenedor [data-rueda]; escondida hasta que se pulsa su botón.
function crearRueda(raiz, inicial, alCambiar) {
  const pieza = (clase) => raiz.querySelector(clase);
  const lienzo = pieza('canvas'), barra = pieza('.r-brillo'), boton = pieza('.r-boton'), panelRueda = pieza('.r-panel');
  const c = lienzo.getContext('2d'), L = lienzo.width, R = L / 2 - 4;
  let [h, s, v] = hexAHsv(inicial), imagen = null, brilloDibujado = null;

  function dibujarDisco() {
    imagen = c.createImageData(L, L);
    for (let y = 0; y < L; y++) for (let x = 0; x < L; x++) {
      const dx = x - L / 2, dy = y - L / 2, d = Math.hypot(dx, dy) / R;
      if (d > 1.006) continue;
      const [r, g, b] = hsvARgb((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, Math.min(d, 1), v), i = (y * L + x) * 4;
      imagen.data[i] = r; imagen.data[i + 1] = g; imagen.data[i + 2] = b; imagen.data[i + 3] = d > 1 ? 120 : 255;
    }
    brilloDibujado = v;
  }
  function actualizar(avisar = true) {
    barra.value = Math.round(v * 100);
    if (!panelRueda.hidden) {                              // el disco se dibuja solo cuando se ve
      if (brilloDibujado !== v) dibujarDisco();
      c.putImageData(imagen, 0, 0);
      const a = h * Math.PI / 180, x = L / 2 + Math.cos(a) * s * R, y = L / 2 + Math.sin(a) * s * R;
      c.lineWidth = 6; c.strokeStyle = '#000'; c.beginPath(); c.arc(x, y, 16, 0, 7); c.stroke();
      c.lineWidth = 3; c.strokeStyle = '#fff'; c.beginPath(); c.arc(x, y, 16, 0, 7); c.stroke();
    }
    const hex = hsvAHex(h, s, v);
    pieza('.r-hex').textContent = hex;
    pieza('.r-muestra').style.background = hex;
    barra.style.setProperty('--pleno', hsvAHex(h, s, 1));
    lienzo.setAttribute('aria-valuetext', hex);
    if (avisar) alCambiar(hex);
  }
  function elegir(e) {
    const caja = lienzo.getBoundingClientRect();
    const dx = (e.clientX - caja.left) / caja.width * L - L / 2, dy = (e.clientY - caja.top) / caja.height * L - L / 2;
    h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360; s = Math.min(1, Math.hypot(dx, dy) / R);
    actualizar();
  }
  lienzo.addEventListener('pointerdown', (e) => { lienzo.setPointerCapture(e.pointerId); elegir(e); });
  lienzo.addEventListener('pointermove', (e) => { if (lienzo.hasPointerCapture(e.pointerId)) elegir(e); });
  lienzo.addEventListener('keydown', (e) => {
    const paso = e.shiftKey ? 3 : 1;
    const cambio = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, .05], ArrowDown: [0, -.05] }[e.key];
    if (!cambio) return;
    e.preventDefault();
    h = (h + cambio[0] * paso + 360) % 360; s = Math.max(0, Math.min(1, s + cambio[1] * paso));
    actualizar();
  });
  barra.addEventListener('input', () => { v = barra.value / 100; actualizar(); });
  const mostrar = (abrir) => {
    panelRueda.hidden = !abrir; boton.ariaExpanded = String(abrir);
    if (abrir) { actualizar(false); lienzo.focus(); }
  };
  boton.addEventListener('click', () => mostrar(panelRueda.hidden));
  pieza('.r-listo').addEventListener('click', () => { mostrar(false); boton.focus(); });
  panelRueda.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); mostrar(false); boton.focus(); } });
  actualizar(false);
  return {
    valor: () => hsvAHex(h, s, v),
    poner(hex) { [h, s, v] = hexAHsv(hex); actualizar(false); },
    cerrar() { mostrar(false); },
  };
}

/* ---------- Decorar el árbol ---------- */
const ICONOS = {
  clasico: 'M15 3l-5 7h3l-6 7h3l-6 8h22l-6-8h3l-6-7h3zM15 25v3',
  delgado: 'M15 2l-3 8h2l-4 7h2l-4 8h14l-4-8h2l-4-7h2zM15 25v3',
  frondoso: 'M15 4l-7 7h3l-8 7h3l-4 7h26l-4-7h3l-8-7h3zM15 25v3',
  esfera: 'M15 9a8 8 0 1 0 .01 0M13 9V6h4v3',
  estrella: 'M15 4l3.3 7 7.5.9-5.6 5.1 1.5 7.5-6.7-3.8-6.7 3.8 1.5-7.5-5.6-5.1 7.5-.9z',
  campana: 'M15 4c-5 0-7 4-7 9 0 4-2 6-4 8h22c-2-2-4-4-4-8 0-5-2-9-7-9zM12 22a3 3 0 0 0 6 0',
  baston: 'M12 27V10a4.5 4.5 0 0 1 9 0v3M12 15l3-2M12 20l3-2M12 25l3-2',
  copo: 'M15 3v24M4.6 9l20.8 12M4.6 21l20.8-12M12 5l3 3 3-3M12 25l3-3 3 3',
  corazon: 'M15 25S4 18 4 11a5.5 5.5 0 0 1 11-1 5.5 5.5 0 0 1 11 1c0 7-11 14-11 14z',
  mono: 'M15 14c-3-5-10-7-10-2s7 3 10 2zM15 14c3-5 10-7 10-2s-7 3-10 2zM15 14l-4 10M15 14l4 10',
  ninguna: 'M15 5a10 10 0 1 0 .01 0M8 22L22 8',
  cordon: 'M3 9c6 9 18 9 24 0M3 13c6 9 18 9 24 0',
  perlas: 'M4 10a1.8 1.8 0 1 0 .01 0M9 15a1.8 1.8 0 1 0 .01 0M15 17a1.8 1.8 0 1 0 .01 0M21 15a1.8 1.8 0 1 0 .01 0M26 10a1.8 1.8 0 1 0 .01 0',
  oropel: 'M3 10l2 4 2-3 2 4 2-3 2 4 2-3 2 4 2-3 2 4 2-3 2 4 2-4',
  no: 'M15 5a10 10 0 1 0 .01 0M8 22L22 8',
  si: 'M15 3v24M4.6 9l20.8 12M4.6 21l20.8-12',
  noche: 'M20 5a10 10 0 1 0 6 14A8 8 0 0 1 20 5z',
  montanas: 'M2 25l8-14 5 7 4-6 9 13zM8 15l2-4 2 3M17 15l2-3 2 3',
  pueblo: 'M4 26V14l7-6 7 6v12zM18 26V17l4-4 4 4v9M9 26v-5h4v5M8 15h2M12 15h2',
  bosque: 'M8 4l-5 9h3l-4 7h12l-4-7h3zM8 20v5M22 8l-4 8h2l-3 6h10l-3-6h2zM22 22v4',
  aurora: 'M3 13c4-6 8 2 12-4s8 2 12-4M3 19c4-6 8 2 12-4s8 2 12-4M3 26h24',
};
const OPCIONES_DECO = {
  forma: FORMAS_ARBOL, adornos: ADORNOS, textura: TEXTURAS,
  colores: Object.fromEntries(Object.entries(COMBINACIONES).map(([k, [nombre]]) => [k, nombre])), punta: PUNTAS, guirnalda: GUIRNALDAS,
  luces: Object.fromEntries(Object.entries(LUCES).map(([k, [nombre]]) => [k, nombre])),
  nieve: { no: 'Sin nieve', si: 'Con nieve' },
  fondo: FONDOS,
};
const decorar = $('decorar'), formDecorar = $('form-decorar');
const sectores = (colores) => (colores.length === 1 ? colores[0]
  : `conic-gradient(${colores.map((c, i) => `${c} ${i / colores.length * 100}% ${(i + 1) / colores.length * 100}%`).join(', ')})`);
// Estado de lo que se ve: en el inicio es el árbol nuevo; en un árbol, lo que su dueño está probando.
const estado = { tono: TONOS.pino[1], deco: completarDecoracion({}) };

for (const caja of formDecorar.querySelectorAll('[data-deco]')) {
  const nombre = caja.dataset.deco, varios = nombre === 'adornos', luces = nombre === 'luces' || nombre === 'colores';
  if (!caja.querySelector('legend span')) caja.querySelector('legend').append(document.createElement('span'));
  for (const [clave, texto] of Object.entries(OPCIONES_DECO[nombre])) {
    const etiqueta = document.createElement('label'), entrada = document.createElement('input');
    Object.assign(entrada, { type: varios ? 'checkbox' : 'radio', name: nombre, value: clave });
    etiqueta.append(entrada);
    if (luces) {
      etiqueta.title = texto; entrada.ariaLabel = texto;
      if (clave === 'auto') etiqueta.dataset.auto = '';      // se pinta con los colores del árbol en mostrarDeco
      else etiqueta.style.setProperty('--muestra', clave === 'propio'
        ? 'conic-gradient(#ff4040, #ffc23d, #3fd36b, #3dffc0, #4a86ff, #c45cff, #ff4040)'
        : sectores((luces && nombre === 'luces' ? LUCES : COMBINACIONES)[clave][1]));
    } else {
      if (nombre === 'textura') { const trozo = document.createElement('span'); trozo.className = `textura ${clave}`; etiqueta.append(trozo); }
      else etiqueta.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 30 30" aria-hidden="true"><path d="${ICONOS[clave]}"/></svg>`);
      etiqueta.append(texto);
    }
    caja.append(etiqueta);
  }
}

const ruedaTono = crearRueda(formDecorar.querySelector('[data-rueda=tono]'), estado.tono, (hex) => { estado.tono = hex; mostrarDeco(); });
const ruedaLuz = crearRueda(formDecorar.querySelector('[data-rueda=luz]'), estado.deco.luz, (hex) => { estado.deco.luz = hex; mostrarDeco(); });

// Lleva el estado al formulario (al abrir o deshacer).
function ponerDeco(tono, deco) {
  estado.tono = tono.startsWith('#') ? tono : coloresDelArbol(tono)[0];
  estado.deco = completarDecoracion(deco);
  const e = formDecorar.elements;
  for (const nombre of ['forma', 'colores', 'textura', 'luces', 'punta', 'guirnalda', 'intensidad', 'fondo']) e[nombre].value = estado.deco[nombre];
  e.nieve.value = estado.deco.nieve ? 'si' : 'no';
  for (const caja of e.adornos) caja.checked = estado.deco.adornos.includes(caja.value);
  ruedaTono.poner(estado.tono); ruedaLuz.poner(estado.deco.luz);
  mostrarDeco();
}
// Lee el formulario, dibuja el árbol y nombra lo elegido.
function mostrarDeco() {
  formDecorar.querySelector('[data-rueda=luz]').hidden = estado.deco.luces !== 'propio';
  for (const caja of formDecorar.querySelectorAll('[data-deco]')) {
    const nombre = caja.dataset.deco, valor = estado.deco[nombre];
    if (nombre !== 'adornos') caja.querySelector('legend span').textContent = OPCIONES_DECO[nombre][nombre === 'nieve' ? (valor ? 'si' : 'no') : valor];
  }
  formDecorar.querySelector('[data-auto]').style.setProperty('--muestra', sectores(coloresDelArbol(estado.tono)[1]));
  formDecorar.querySelector('.intensidad span').textContent = `${estado.deco.intensidad} %`;
  // Arrastrar una rueda da muchos eventos por cuadro: el árbol se repinta una sola vez por cuadro.
  if (!mostrarDeco.cuadro) mostrarDeco.cuadro = requestAnimationFrame(() => {
    mostrarDeco.cuadro = 0;
    escena?.decorar(estado.tono, estado.deco);
  });
}
formDecorar.addEventListener('input', (e) => {
  if (e.target.name === 'intensidad') { estado.deco.intensidad = Number(e.target.value); mostrarDeco(); }
});
formDecorar.addEventListener('change', (e) => {
  const { name } = e.target, f = formDecorar.elements;
  if (name === 'adornos') {
    const elegidos = [...f.adornos].filter((c) => c.checked).map((c) => c.value);
    if (!elegidos.length) { e.target.checked = true; return avisar('Deja al menos un tipo de adorno.'); }
    estado.deco.adornos = elegidos;
  } else if (name === 'nieve') estado.deco.nieve = f.nieve.value === 'si';
  else if (name === 'intensidad') estado.deco.intensidad = Number(f.intensidad.value);
  else if (name in estado.deco) estado.deco[name] = f[name].value;
  else return;
  mostrarDeco();
});
function abrirDecorar() {
  formDecorar.querySelector('.error').textContent = '';
  decorar.showModal();
  escena?.ver('panel');
}

/* ---------- Libreta para dibujar y pegar stickers ---------- */
const TINTAS = ['#1b1b1f', '#c2202e', '#1f7a4d', '#2747a8', '#d9a02b', '#b72994'];
// Stickers dibujados con los mismos trazos de los iconos: se ven igual en cualquier equipo, sin depender de emojis.
const STICKERS = {
  estrella: ['#f2b632', true], corazon: ['#d9334a', true], campana: ['#e0a92e', true], clasico: ['#2f8a55', true],
  esfera: ['#c2202e', true], mono: ['#c2202e', true], copo: ['#5aa9e6', false], baston: ['#d9334a', false],
};
function crearLibreta(lienzo) {
  const c = lienzo.getContext('2d', { willReadFrequently: true }), W = lienzo.width, H = lienzo.height, historia = [];
  let tinta = TINTAS[0], sticker = null, ultimo = null, vacia = true;
  const fondo = () => { c.fillStyle = '#fbf6ec'; c.fillRect(0, 0, W, H); };
  const punto = (e) => { const r = lienzo.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; };
  const guardar = () => { historia.push([c.getImageData(0, 0, W, H), vacia]); if (historia.length > 25) historia.shift(); };
  function pegar(nombre, x, y) {
    const [color, relleno] = STICKERS[nombre], ruta = new Path2D(ICONOS[nombre]), tam = 90;
    c.save(); c.translate(x - tam / 2, y - tam / 2); c.scale(tam / 30, tam / 30);
    c.lineCap = c.lineJoin = 'round';
    if (relleno) { c.fillStyle = color; c.fill(ruta); c.lineWidth = 1.2; c.strokeStyle = '#0005'; c.stroke(ruta); }
    else { c.lineWidth = 2.6; c.strokeStyle = color; c.stroke(ruta); }
    c.restore();
  }
  lienzo.addEventListener('pointerdown', (e) => {
    e.preventDefault(); guardar(); vacia = false;
    const [x, y] = punto(e);
    if (sticker) return pegar(sticker, x, y);
    lienzo.setPointerCapture(e.pointerId); ultimo = [x, y];
    c.strokeStyle = tinta; c.lineWidth = 7; c.lineCap = c.lineJoin = 'round';
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + .1, y); c.stroke();
  });
  lienzo.addEventListener('pointermove', (e) => {
    if (!ultimo || !lienzo.hasPointerCapture(e.pointerId)) return;
    const [x, y] = punto(e);
    c.beginPath(); c.moveTo(...ultimo); c.lineTo(x, y); c.stroke(); ultimo = [x, y];
  });
  for (const fin of ['pointerup', 'pointercancel']) lienzo.addEventListener(fin, () => { ultimo = null; });

  // Botones: un color de lápiz o un sticker activo a la vez.
  const elegir = (boton) => { for (const b of document.querySelectorAll('.tintas button, .stickers button')) b.ariaChecked = String(b === boton); };
  const tintas = TINTAS.map((color, i) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: `Lápiz ${i + 1}` });
    b.setAttribute('role', 'radio'); b.style.setProperty('--tinta', color);
    b.addEventListener('click', () => { tinta = color; sticker = null; elegir(b); });
    return b;
  });
  document.querySelector('.tintas').append(...tintas);
  document.querySelector('.stickers').append(...Object.entries(STICKERS).map(([nombre, [color, relleno]]) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: `Sticker ${nombre}` });
    b.setAttribute('role', 'radio');
    b.innerHTML = `<svg viewBox="0 0 30 30" aria-hidden="true"><path d="${ICONOS[nombre]}" fill="${relleno ? color : 'none'}" stroke="${relleno ? '#0005' : color}" stroke-width="${relleno ? 1 : 2.4}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    b.addEventListener('click', () => { sticker = nombre; elegir(b); });
    return b;
  }));
  $('deshacer').addEventListener('click', () => { if (historia.length) { const [imagen, antes] = historia.pop(); c.putImageData(imagen, 0, 0); vacia = antes; } });
  $('borrar-dibujo').addEventListener('click', () => { guardar(); fondo(); vacia = true; });
  const reiniciar = () => { historia.length = 0; fondo(); vacia = true; tinta = TINTAS[0]; sticker = null; elegir(tintas[0]); };
  reiniciar();
  return {
    vacia: () => vacia,
    reiniciar,
    // WebP si el navegador sabe hacerlo (pesa poco); si no, PNG. null si no cabe.
    exportar() {
      for (const calidad of [.9, .75, .6]) { const url = lienzo.toDataURL('image/webp', calidad); if (url.length <= MAX_DIBUJO) return url; }
      return null;
    },
  };
}

/* ---------- Diálogos ---------- */
for (const dialogo of document.querySelectorAll('dialog')) dialogo.querySelector('.cerrar').addEventListener('click', () => dialogo.close());
for (const dialogo of [panel, lectura]) dialogo.addEventListener('close', () => { escena?.previsualizar(null); escena?.ver('arbol'); });

for (const boton of document.querySelectorAll('.copiable button')) boton.addEventListener('click', async () => {
  const campo = boton.previousElementSibling;
  campo.select();
  // navigator.clipboard no existe en http fuera de localhost; execCommand sí funciona ahí.
  const copiado = navigator.clipboard ? await navigator.clipboard.writeText(campo.value).then(() => true, () => false) : document.execCommand('copy');
  boton.textContent = copiado ? 'Copiado' : 'Usa Ctrl+C';
  setTimeout(() => { boton.textContent = 'Copiar'; }, 2000);
});

/* ---------- Inicio ---------- */
function mostrarInicio() {
  $('inicio').hidden = false;
  plantar.elements.nombre.maxLength = MAX_NOMBRE;
  const formas = Object.keys(FORMAS), papeles = Object.keys(PAPELES), colores = Object.keys(COLORES), cintas = Object.keys(CINTAS);
  escena?.ver('inicio');
  escena?.poner(Array.from({ length: 13 }, (_, i) => ({
    id: i + 1, forma: formas[i % 4], papel: papeles[(i >> 1) % papeles.length], color: colores[i * 3 % 10], cinta: cintas[i * 2 % 5],
    mono: Object.keys(MONOS)[i % 3],
  })));
  ponerDeco(estado.tono, estado.deco);
  $('decorar-abrir').addEventListener('click', abrirDecorar);
  formDecorar.addEventListener('submit', (e) => { e.preventDefault(); decorar.close(); });
  decorar.addEventListener('close', () => { escena?.ver('inicio'); $('decorar-abrir').focus(); });

  const mio = Object.entries(llavero()).at(-1);
  if (mio) { $('ir-mio').href = `/a/${mio[0]}`; $('ir-mio').textContent = `Ir al árbol de ${mio[1].nombre}`; $('ir-mio').hidden = false; }

  plantar.addEventListener('submit', (e) => {
    e.preventDefault();
    enviar(plantar, async (datos) => {
      const nuevo = await pedir('/api/arboles', { ...datos, tono: estado.tono, decoracion: estado.deco });
      guardarClave(nuevo.codigo, { clave: nuevo.clave, nombre: datos.nombre.trim() });
      location.assign(`/a/${nuevo.codigo}#listo`);
    });
  });
  $('tengo').addEventListener('click', () => entrar.showModal());
  $('formulario-entrar').addEventListener('submit', (e) => {
    e.preventDefault();
    enviar(e.target, async ({ clave }) => {
      const { codigo: cod } = await pedir('/api/entrar', { clave });
      const { nombre } = await pedir(`/api/arboles/${cod}`);
      guardarClave(cod, { clave: clave.trim(), nombre });
      location.assign(`/a/${cod}`);
    });
  });
}

/* ---------- Un árbol ---------- */
function pintarArbol() {
  const n = arbol.regalos.length, fecha = new Date(arbol.abre);
  const dia = new Intl.DateTimeFormat('es-SV', { day: 'numeric', month: 'long', timeZone: 'America/El_Salvador' }).format(fecha);
  const dias = Math.ceil((fecha - Date.now()) / 86_400_000);
  $('titulo').textContent = document.title = `El árbol de ${arbol.nombre}`;
  $('cuenta').textContent = n === 1 ? '1 regalo bajo el árbol' : n ? `${n} regalos bajo el árbol`
    : arbol.propio ? 'Aún no hay regalos. Comparte tu enlace.' : 'Aún no hay regalos. Deja el primero.';
  $('fecha').textContent = !arbol.abierto ? `Se abren el ${dia}. ${dias <= 1 ? 'Falta menos de un día.' : `Faltan ${dias} días.`}`
    : arbol.propio ? 'Ya puedes abrir tus regalos.' : `Ya llegó el día. Solo ${arbol.nombre} puede leer los mensajes.`;
  $('ver').hidden = !(arbol.propio && arbol.abierto && n);
  $('dejar').hidden = arbol.propio;
  $('compartir').hidden = !arbol.propio;
  $('compartir').classList.toggle('principal', $('ver').hidden);
  $('otro').hidden = arbol.propio;
  $('nota').textContent = `Solo ${arbol.nombre} podrá leer tu nombre y tu mensaje, a partir del ${dia}.`;
  $('decorar-mio').hidden = !arbol.propio;
  if (!decorar.open) escena?.decorar(arbol.tono, arbol.decoracion);
  for (const nombre of document.querySelectorAll('[data-para]')) nombre.textContent = arbol.nombre;
  escena?.poner(arbol.regalos, arbol.nombre);
}

async function cargar() {
  arbol = await pedir(`/api/arboles/${codigo}`, null, llavero()[codigo]?.clave);
  pintarArbol();
}

// La imagen se pide con la clave (un <img> no puede mandarla) y se guarda para no volver a bajarla.
const dibujos = new Map();
function dibujoDe(r) {
  const img = Object.assign(document.createElement('img'), { alt: `Dibujo de ${r.de}`, width: 600, height: 400 });
  if (!dibujos.has(r.id)) dibujos.set(r.id, fetch(`/api/arboles/${codigo}/regalos/${r.id}/dibujo`, {
    headers: { authorization: `Bearer ${llavero()[codigo]?.clave}` },
  }).then((x) => (x.ok ? x.blob() : Promise.reject())).then((b) => URL.createObjectURL(b)).catch(() => { dibujos.delete(r.id); return ''; }));
  dibujos.get(r.id).then((url) => { if (url) img.src = url; else img.remove(); });
  return img;
}
function abrirLectura(id) {
  $('mensajes').replaceChildren(...arbol.regalos.map((r) => {
    const li = document.createElement('li'), mensaje = document.createElement('p'), de = document.createElement('footer');
    mensaje.textContent = r.mensaje; de.textContent = r.de;
    de.style.setProperty('--muestra', colorDe(r.color, COLORES)); de.style.setProperty('--cinta', colorDe(r.cinta, CINTAS));
    if (r.mensaje) li.append(mensaje);
    if (r.dibujo) li.append(dibujoDe(r));
    li.append(de);
    if (r.id === id) { li.className = 'elegido'; li.tabIndex = -1; }
    return li;
  }));
  lectura.showModal();
  escena?.ver('panel');
  escena?.abrir(id ? [id] : arbol.regalos.map((r) => r.id));
  lectura.querySelector('.elegido')?.focus();
}

function irAPaso(nuevo) {
  paso = nuevo;
  for (const parte of formulario.querySelectorAll('[data-paso]')) parte.hidden = Number(parte.dataset.paso) !== paso;
  $('panel-titulo').textContent = paso === 1 ? 'Elige la caja' : 'Escribe tu mensaje';
  $('seguir').textContent = paso === 1 ? 'Siguiente' : 'Dejar bajo el árbol';
  $('atras').hidden = paso === 1;
  formulario.querySelector('.error').textContent = '';
}
// La caja tal como se dibuja y se envía: con los colores de la rueda resueltos y la etiqueta como sí/no.
let ruedaPapel = null, ruedaCinta = null, libreta = null;
function caja() {
  const datos = Object.fromEntries(new FormData(formulario));
  if (datos.color === 'propio') datos.color = ruedaPapel.valor();
  if (datos.cinta === 'propio') datos.cinta = ruedaCinta.valor();
  return { ...datos, etiqueta: datos.etiqueta === 'on', para: arbol?.nombre ?? '' };
}

function mostrarArbol() {
  $('arbol').hidden = false;
  formulario.elements.de.maxLength = MAX_DE;
  formulario.elements.mensaje.maxLength = MAX_MENSAJE;
  const verCaja = () => { if (panel.open) escena?.previsualizar(caja()); };
  ruedaPapel = crearRueda(formulario.querySelector('[data-rueda=color]'), '#2a8c93', verCaja);
  ruedaCinta = crearRueda(formulario.querySelector('[data-rueda=cinta]'), '#f4f2ee', verCaja);
  libreta = crearLibreta($('libreta'));
  nombrarMuestras(formulario);
  formulario.addEventListener('change', (e) => {
    if (e.target.type !== 'radio' && e.target.type !== 'checkbox') return;
    nombrarMuestras(formulario); verCaja();
  });
  $('dejar').addEventListener('click', () => { irAPaso(1); panel.showModal(); escena?.ver('panel'); escena?.previsualizar(caja()); });
  $('atras').addEventListener('click', () => irAPaso(1));
  formulario.addEventListener('submit', (e) => {
    e.preventDefault();
    if (paso === 1) { irAPaso(2); formulario.elements.de.focus(); return; }
    enviar(formulario, async () => {
      const { para, ...datos } = caja();
      if (!libreta.vacia()) {
        datos.dibujo = libreta.exportar();
        if (!datos.dibujo) throw new Error('El dibujo quedó muy pesado. Borra un poco e inténtalo otra vez.');
      }
      if (!datos.mensaje.trim() && !datos.dibujo) throw new Error('Escribe un mensaje o haz un dibujo.');
      await pedir(`/api/arboles/${codigo}/regalos`, datos);
      formulario.reset(); libreta.reiniciar(); nombrarMuestras(formulario); panel.close();
      avisar('Tu regalo ya está bajo el árbol.');
      await cargar().catch(console.error);   // el regalo ya se guardó: un fallo aquí no debe invitar a repetirlo
    });
  });
  $('ver').addEventListener('click', () => abrirLectura());
  // El dueño prueba la decoración en vivo; si cierra sin guardar, el árbol vuelve a como estaba.
  $('decorar-mio').addEventListener('click', () => {
    ponerDeco(arbol.tono, arbol.decoracion);
    $('decorar-listo').textContent = 'Guardar';
    abrirDecorar();
  });
  decorar.addEventListener('close', () => {
    escena?.decorar(arbol.tono, arbol.decoracion); escena?.ver('arbol'); $('decorar-mio').focus();
  });
  formDecorar.addEventListener('submit', (e) => {
    e.preventDefault();
    enviar(formDecorar, async () => {
      const cambios = { tono: estado.tono, decoracion: estado.deco };
      await fetch(`/api/arboles/${codigo}/decoracion`, {
        method: 'POST', body: JSON.stringify(cambios),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${llavero()[codigo]?.clave}` },
      }).then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'No se pudo guardar. Inténtalo otra vez.'); },
        (error) => { throw error instanceof TypeError ? new Error('No hay conexión con el servidor. Inténtalo otra vez.') : error; });
      Object.assign(arbol, cambios);
      decorar.close();
      avisar('Tu árbol quedó decorado.');
    });
  });
  $('compartir').addEventListener('click', () => {
    $('enlace').value = location.origin + location.pathname;
    $('clave').value = llavero()[codigo].clave;
    acceso.showModal();
  });
  const mio = Object.entries(llavero()).at(-1);
  if (mio) { $('otro').href = `/a/${mio[0]}`; $('otro').textContent = 'Ir a mi árbol'; }

  cargar().then(() => {
    if (location.hash === '#listo' && arbol.propio) { history.replaceState(null, '', location.pathname); $('compartir').click(); }
    setInterval(() => { if (!document.hidden && !lectura.open && !decorar.open) cargar().catch(console.error); }, 30_000);
  }, (error) => {
    $('titulo').textContent = error.estado === 404 ? 'Este árbol no existe' : 'No se pudo cargar';
    $('cuenta').textContent = error.estado === 404 ? 'Revisa que el enlace esté completo.' : error.message;
    $('otro').hidden = false;
  });
}

if (codigo) mostrarArbol(); else mostrarInicio();
