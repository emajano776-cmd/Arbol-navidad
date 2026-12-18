// Lo usan el servidor (para validar) y el navegador (para dibujar).
export const FORMAS = { cubo: 'Cubo', alto: 'Alto', plano: 'Plano', redondo: 'Redondo' };
export const PAPELES = { liso: 'Liso', metal: 'Metálico', puntos: 'Puntos', rayas: 'Rayas', estrellas: 'Estrellas', cuadros: 'Cuadros', copos: 'Copos' };
export const MONOS = { clasico: 'Clásico', roseta: 'Roseta', sencillo: 'Sencillo', ninguno: 'Sin moño' };
export const COLORES = {
  rojo: ['Rojo', '#c2202e'], naranja: ['Naranja', '#d85829'], mostaza: ['Mostaza', '#d9a02b'],
  verde: ['Verde', '#1f7a4d'], turquesa: ['Turquesa', '#2a8c93'], azul: ['Azul', '#2747a8'],
  violeta: ['Violeta', '#7d73bf'], magenta: ['Magenta', '#b72994'], blanco: ['Blanco', '#ecebe9'],
  grafito: ['Grafito', '#33343a'],
};
export const CINTAS = {
  dorado: ['Dorado', '#d8a838'], plata: ['Plata', '#c9ccd1'], blanco: ['Blanco', '#f4f2ee'],
  rojo: ['Rojo', '#b51f2b'], negro: ['Negro', '#17181b'],
};
// Color del árbol y, después, los de sus adornos.
export const TONOS = {
  nieve: ['Nieve', '#ecebe9', ['#7d73bf', '#d85829', '#b72994']],
  pino: ['Pino', '#2f7a50', ['#d8a838', '#c2202e', '#ecebe9']],
  noche: ['Noche', '#3c55a5', ['#c9ccd1', '#d8a838', '#7fb4d8']],
  violeta: ['Violeta', '#8d82d6', ['#d8a838', '#ecebe9', '#b72994']],
  cobre: ['Cobre', '#cf6a3c', ['#ecebe9', '#d8a838', '#43345f']],
};
export const MAX_NOMBRE = 40;
export const MAX_DE = 60;
export const MAX_MENSAJE = 1000;
export const MAX_DIBUJO = 300_000;   // caracteres de la imagen en base64 (unos 220 KB)
// Color de un regalo: una clave del catálogo o un #rrggbb elegido en la rueda.
export const colorDe = (valor, lista) => (esHex(valor) ? valor : lista[valor]?.[1] ?? '#888888');

// El árbol puede llevar un color propio (#rrggbb, elegido en la rueda) o, en árboles viejos, una clave de TONOS.
export const esHex = (valor) => typeof valor === 'string' && /^#[0-9a-f]{6}$/i.test(valor);
function aHsl(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function deHsl(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h / 60) % 6];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}
// Devuelve [color del árbol, [tres colores de adornos]].
export function coloresDelArbol(tono) {
  if (Object.hasOwn(TONOS, tono)) return TONOS[tono].slice(1);
  const color = esHex(tono) ? tono.toLowerCase() : TONOS.pino[1];
  const [h, s, l] = aHsl(color);
  return [color, ['#d8a838', deHsl((h + 180) % 360, Math.min(Math.max(s, .45), .7), .5), l > .7 ? '#43345f' : '#ecebe9']];
}

/* ---------- Decoración del árbol ---------- */
export const FORMAS_ARBOL = { clasico: 'Clásico', delgado: 'Delgado', frondoso: 'Frondoso' };
export const ADORNOS = { esfera: 'Esferas', estrella: 'Estrellas', campana: 'Campanas', baston: 'Bastones', copo: 'Copos', corazon: 'Corazones' };
export const TEXTURAS = {
  brillante: 'Brillante', mate: 'Mate', cristal: 'Cristal', terciopelo: 'Terciopelo',
  algodon: 'Algodón', nieve: 'Nevado',
};
// Nombre y colores que se reparten entre las luces; «propio» usa el color elegido en su rueda.
export const LUCES = {
  calidas: ['Cálidas', ['#ffb84d']], blancas: ['Blancas', ['#fff1d6']], hielo: ['Hielo', ['#8fd0ff', '#f2f8ff']],
  multicolor: ['Multicolor', ['#ff4040', '#3fd36b', '#4a86ff', '#ffc23d', '#c45cff']],
  navidad: ['Navidad', ['#ff3a3a', '#3fd36b']], caramelo: ['Caramelo', ['#ff4a6a', '#fff1e8']],
  oro: ['Oro y plata', ['#ffb84d', '#e6ecff']], aurora: ['Aurora', ['#3dffc0', '#4a86ff', '#b45cff']],
  rosa: ['Rosa', ['#ff6fb5', '#ffc2e0']], fuego: ['Fuego', ['#ff4a1c', '#ffb84d']], propio: ['Color propio', []],
};
// Combinaciones de tres colores para los adornos; «auto» los saca del color del árbol.
export const COMBINACIONES = {
  auto: ['Según el árbol', []],
  clasica: ['Clásica', ['#c2202e', '#d8a838', '#f4f2ee']],
  dorada: ['Dorada', ['#d8a838', '#f3dc9a', '#9c7420']],
  plata: ['Plata y azul', ['#c9ccd1', '#2747a8', '#eef3ff']],
  hielo: ['Hielo', ['#9fd4ff', '#ffffff', '#5b7fd6']],
  vino: ['Vino y oro', ['#7a1535', '#d8a838', '#d48a9e']],
  medianoche: ['Medianoche', ['#1d2a5c', '#c9ccd1', '#7d73bf']],
  rustica: ['Rústica', ['#8c3b2a', '#d9b26f', '#f1e6d0']],
  dulce: ['Dulce', ['#ff8fb8', '#f4f2ee', '#8fd3e8']],
  pastel: ['Pastel', ['#b8a6f0', '#a8e6cf', '#ffd3b6']],
  tropical: ['Tropical', ['#ff7a3d', '#21b5a5', '#ffd23f']],
  primarios: ['Primarios', ['#e53935', '#1e88e5', '#fdd835']],
  violeta: ['Violeta', ['#7d73bf', '#b72994', '#ecebe9']],
};
export const FONDOS = { noche: 'Noche', montanas: 'Montañas', pueblo: 'Pueblo', bosque: 'Bosque', aurora: 'Aurora boreal' };
export const PUNTAS = { estrella: 'Estrella', mono: 'Moño', copo: 'Copo' };
export const GUIRNALDAS = { ninguna: 'Ninguna', cordon: 'Cordón', perlas: 'Perlas', oropel: 'Oropel' };
export const DECORACION = Object.freeze({
  forma: 'clasico', adornos: ['esfera'], colores: 'auto', textura: 'brillante', luces: 'calidas', luz: '#ffb84d', intensidad: 100,
  punta: 'estrella', guirnalda: 'ninguna', nieve: false, fondo: 'noche',
});

// Devuelve una copia limpia o lanza un Error con un mensaje para la persona.
export function validarDecoracion(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('La decoración no es válida.');
  const una = (valor, lista) => {
    if (typeof valor !== 'string' || !Object.hasOwn(lista, valor)) throw new Error('Esa opción no existe.');
    return valor;
  };
  if (!Array.isArray(d.adornos) || !d.adornos.length) throw new Error('Elige al menos un tipo de adorno.');
  const adornos = [...new Set(d.adornos.map((a) => una(a, ADORNOS)))];
  if (!esHex(d.luz)) throw new Error('El color de las luces no es válido.');
  if (typeof d.nieve !== 'boolean') throw new Error('La decoración no es válida.');
  const intensidad = d.intensidad ?? DECORACION.intensidad;
  if (!Number.isInteger(intensidad) || intensidad < 20 || intensidad > 150) throw new Error('El brillo de las luces no es válido.');
  return {
    forma: una(d.forma, FORMAS_ARBOL), adornos, colores: una(d.colores ?? DECORACION.colores, COMBINACIONES),
    textura: una(d.textura, TEXTURAS), luces: una(d.luces, LUCES), luz: d.luz.toLowerCase(), intensidad, punta: una(d.punta, PUNTAS), guirnalda: una(d.guirnalda, GUIRNALDAS), nieve: d.nieve,
    fondo: una(d.fondo ?? DECORACION.fondo, FONDOS),
  };
}
// Para dibujar: los árboles viejos no tienen decoración y se ven como siempre.
// Si una opción ya no existe (p. ej. una textura que se quitó), solo esa vuelve a la de por defecto.
export function completarDecoracion(d) {
  const limpia = { ...DECORACION, adornos: [...DECORACION.adornos] };
  for (const [clave, valor] of Object.entries(d && typeof d === 'object' ? d : {})) {
    if (!Object.hasOwn(DECORACION, clave)) continue;
    try { validarDecoracion({ ...limpia, [clave]: valor }); limpia[clave] = valor; } catch { /* se queda la de por defecto */ }
  }
  return validarDecoracion(limpia);
}
// Colores de las luces, uno por foco que se repite.
export const coloresDeLuces = ({ luces, luz }) => (luces === 'propio' ? [luz] : LUCES[luces][1]);
// Los tres colores de los adornos: la combinación elegida o los que van con el árbol.
export const coloresDeAdornos = (tono, { colores }) => (colores === 'auto' ? coloresDelArbol(tono)[1] : COMBINACIONES[colores][1]);
