import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { crearFondo } from './fondos.js';
import { COLORES, CINTAS, colorDe, coloresDelArbol, completarDecoracion, coloresDeLuces, coloresDeAdornos } from './catalogo.js';

const FONDO = '#0b0b0b';
const SUELO_ARBOL = 0.45;
const MEDIDAS = { cubo: [.62, .56, .62], alto: [.48, .86, .48], plano: [.78, .26, .58], redondo: [.66, .46, .66] };
const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Azar con semilla: el árbol es igual para todos y en cada recarga.
let semilla = 7;
const azar = () => { semilla = (semilla * 16807) % 2147483647; return semilla / 2147483647; };

// Sobre colores claros, el dibujo del papel va en rojo; sobre los demás, en blanco.
const contraste = (color) => (new THREE.Color(color).getHSL({}).l > .72 ? '#c2202e' : '#f4f2ee');
function estrella(c, x, y, r) {
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r * .45 : r; c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
  c.fill();
}
function copo(c, x, y, r) {
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3, fx = Math.cos(a), fy = Math.sin(a);
    c.moveTo(x, y); c.lineTo(x + fx * r, y + fy * r);
    for (const lado of [-1, 1]) {                         // ramitas de cada brazo
      const b = a + lado * .7, m = r * .6;
      c.moveTo(x + fx * m, y + fy * m); c.lineTo(x + fx * m + Math.cos(b) * r * .3, y + fy * m + Math.sin(b) * r * .3);
    }
  }
  c.stroke();
}
function papelDe(papel, color) {
  const opciones = { color, roughness: .55 };
  if (papel === 'metal') Object.assign(opciones, { metalness: .9, roughness: .24 });
  if (!['liso', 'metal'].includes(papel)) {
    const lienzo = document.createElement('canvas');
    lienzo.width = lienzo.height = 128;
    const c = lienzo.getContext('2d'), dibujo = contraste(color);
    c.fillStyle = color; c.fillRect(0, 0, 128, 128);
    c.fillStyle = c.strokeStyle = dibujo; c.lineWidth = 3; c.lineCap = 'round';
    if (papel === 'puntos') for (const [x, y] of [[32, 32], [96, 96]]) { c.beginPath(); c.arc(x, y, 13, 0, 7); c.fill(); }
    else if (papel === 'rayas') { c.fillRect(0, 0, 32, 128); c.fillRect(64, 0, 32, 128); }
    else if (papel === 'estrellas') for (const [x, y, r] of [[32, 34, 16], [96, 96, 16], [96, 28, 7], [30, 100, 7]]) estrella(c, x, y, r);
    else if (papel === 'copos') for (const [x, y, r] of [[34, 34, 20], [96, 96, 20], [98, 30, 9], [28, 98, 9]]) copo(c, x, y, r);
    else {                                                 // cuadros escoceses: franjas oscuras y líneas finas
      c.fillStyle = '#00000038';
      for (const p of [8, 72]) { c.fillRect(p, 0, 40, 128); c.fillRect(0, p, 128, 40); }
      c.fillStyle = dibujo + 'aa';
      for (const p of [56, 120]) { c.fillRect(p, 0, 4, 128); c.fillRect(0, p, 128, 4); }
    }
    const textura = new THREE.CanvasTexture(lienzo);
    textura.colorSpace = THREE.SRGBColorSpace;
    textura.wrapS = textura.wrapT = THREE.RepeatWrapping;
    Object.assign(opciones, { color: '#fff', map: textura });   // repetición 1: el tamaño lo dan las UV de cada cara
  }
  return new THREE.MeshStandardMaterial(opciones);
}

// Tarjetita «Para …» con el nombre del dueño del árbol.
function texturaEtiqueta(para) {
  const lienzo = document.createElement('canvas');
  lienzo.width = 256; lienzo.height = 160;
  const c = lienzo.getContext('2d');
  c.fillStyle = '#fbf6ec'; c.fillRect(0, 0, 256, 160);
  c.strokeStyle = '#c2202e'; c.lineWidth = 6; c.strokeRect(10, 10, 236, 140);
  c.fillStyle = '#7a1520'; c.textAlign = 'center';
  c.font = '600 30px "Work Sans", sans-serif'; c.fillText('Para', 128, 62);
  let tam = 46;
  do c.font = `900 ${tam}px Satoshi, "Work Sans", sans-serif`; while (c.measureText(para).width > 210 && (tam -= 2) > 16);
  c.fillText(para, 128, 116);
  const textura = new THREE.CanvasTexture(lienzo);
  textura.colorSpace = THREE.SRGBColorSpace;
  return textura;
}

// UV en unidades reales: el dibujo del papel mide lo mismo en cada cara (sin estirarse en la tapa ni en las cajas altas).
const MOSAICO = .3;   // lo que mide un cuadro de la textura, en unidades de la escena
function uvCaja(geometria, ancho, alto, fondo) {
  const uv = geometria.attributes.uv;
  // Caras de BoxGeometry en orden: +x, -x, +y, -y, +z, -z; 4 vértices cada una.
  const medidas = [[fondo, alto], [fondo, alto], [ancho, fondo], [ancho, fondo], [ancho, alto], [ancho, alto]];
  for (let i = 0; i < uv.count; i++) { const [u, v] = medidas[Math.floor(i / 4)]; uv.setXY(i, uv.getX(i) * u / MOSAICO, uv.getY(i) * v / MOSAICO); }
  return geometria;
}
function uvCilindro(geometria, diametro, alto) {
  const uv = geometria.attributes.uv, normal = geometria.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(normal.getY(i)) < .5) uv.setXY(i, uv.getX(i) * Math.PI * diametro / MOSAICO, uv.getY(i) * alto / MOSAICO);
    else uv.setXY(i, (uv.getX(i) - .5) * diametro / MOSAICO, (uv.getY(i) - .5) * diametro / MOSAICO);   // tapas redondas
  }
  return geometria;
}

// Altura de una caja hasta arriba de la tapa: ahí se apoya la que va encima.
const alturaDe = (forma) => MEDIDAS[forma][1] + .065;

// shortcut: unas 8 mallas por regalo; pasar a InstancedMesh si el árbol llega a cientos y se nota lento.
function crearRegalo({ id, forma, papel, color, cinta, mono = 'clasico', etiqueta = false, para = '' }) {
  const grupo = new THREE.Group();
  grupo.userData.id = id;
  const [w, h, d] = MEDIDAS[forma], tapa = .13;
  const envoltura = papelDe(papel, colorDe(color, COLORES));
  const metalica = cinta === 'dorado' || cinta === 'plata';
  const liston = new THREE.MeshStandardMaterial({ color: colorDe(cinta, CINTAS), roughness: .3, metalness: metalica ? .75 : 0 });
  const tapadera = new THREE.Group();
  grupo.add(tapadera); grupo.userData.tapa = tapadera;
  const pieza = (geometria, material, y, padre = grupo) => {
    const malla = new THREE.Mesh(geometria, material);
    malla.position.y = y; malla.castShadow = malla.receiveShadow = true;
    padre.add(malla);
    return malla;
  };
  const cuerpo = (ancho, alto, fondo) => forma === 'redondo'
    ? uvCilindro(new THREE.CylinderGeometry(ancho / 2, ancho / 2, alto, 40), ancho, alto)
    : uvCaja(new THREE.BoxGeometry(ancho, alto, fondo), ancho, alto, fondo);
  pieza(cuerpo(w, h, d), envoltura, h / 2);
  const cima = h + tapa / 2, borde = h - tapa / 2;
  pieza(cuerpo(w + .05, tapa, d + .05), envoltura, h, tapadera);
  for (const [ancho, fondo] of [[.1, d], [w, .1]]) {
    const extra = (lado, mas) => lado === .1 ? .1 : lado + mas;
    pieza(new THREE.BoxGeometry(extra(ancho, .012), borde, extra(fondo, .012)), liston, borde / 2);
    pieza(new THREE.BoxGeometry(extra(ancho, .064), tapa + .012, extra(fondo, .064)), liston, h, tapadera);
  }
  if (mono === 'clasico') {
    for (const lado of [-1, 1]) {
      const lazo = pieza(new THREE.TorusGeometry(.1, .026, 10, 32), liston, cima + .08, tapadera);
      lazo.scale.set(1.3, .8, 1.8); lazo.position.x = lado * .12; lazo.rotation.z = lado * .45;
      const punta = pieza(new THREE.BoxGeometry(.2, .012, .065), liston, cima + .022, tapadera);
      punta.position.set(lado * .1, cima + .022, .08); punta.rotation.set(0, lado * -.7, lado * -.08);
    }
  } else if (mono === 'roseta') {
    // Como una flor: capas de lazadas en punta que salen del centro, cada capa más corta y más levantada.
    const lazada = new THREE.TorusGeometry(.5, .085, 8, 28);
    for (const [cuantas, largo, alza, fase] of [[8, .2, .2, 0], [7, .17, .62, .45], [5, .13, 1.05, .9]]) {
      for (let k = 0; k < cuantas; k++) {
        const eje = new THREE.Group();                      // gira la lazada hacia su dirección
        eje.position.y = cima + .005; eje.rotation.y = k / cuantas * Math.PI * 2 + fase;
        const lazo = new THREE.Mesh(lazada, liston);
        lazo.scale.set(largo, largo * .42, largo);          // alargada y en punta hacia afuera
        lazo.rotation.z = alza;
        lazo.position.set(Math.cos(alza) * largo * .5, Math.sin(alza) * largo * .5, 0);
        lazo.castShadow = true;
        eje.add(lazo); tapadera.add(eje);
      }
    }
  } else if (mono === 'sencillo') {                       // lazo plano, pegado a la tapa
    for (const lado of [-1, 1]) {
      const lazo = pieza(new THREE.TorusGeometry(.11, .02, 8, 28), liston, cima + .02, tapadera);
      lazo.rotation.x = Math.PI / 2; lazo.scale.set(1.2, .65, 1); lazo.position.x = lado * .13;
    }
  }
  if (mono !== 'ninguno') pieza(new THREE.SphereGeometry(.05, 16, 12), liston, cima + .045, tapadera);
  if (etiqueta && para) {
    const tarjeta = pieza(new THREE.BoxGeometry(.24, .15, .006), new THREE.MeshStandardMaterial({ map: texturaEtiqueta(para), roughness: .8 }), borde * .55);
    tarjeta.position.z = (forma === 'redondo' ? w / 2 : d / 2) + .02; tarjeta.rotation.set(-.12, 0, .1);
  }
  return grupo;
}

function liberar(grupo) {
  grupo.removeFromParent();
  grupo.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.alphaMap?.dispose(); o.material?.dispose(); });
}

// Espiral áurea: cada regalo tiene un sitio fijo y los nuevos van quedando más afuera.
const radioDe = (i) => Math.sqrt(4.6 + i * .3);
// Los regalos se apilan: cada 36 forman un piso más, hasta 3; luego se abre otra vuelta de columnas más afuera.
const POR_PISO = 36, PISOS_PILA = 3;
function lugarDe(i) {
  const bloque = POR_PISO * PISOS_PILA;
  return { columna: Math.floor(i / bloque) * POR_PISO + (i % POR_PISO), piso: Math.floor((i % bloque) / POR_PISO) };
}
function sitio(i) {
  const angulo = i * 2.39996 + 1.1, r = radioDe(i);
  return { x: Math.cos(angulo) * r, z: Math.sin(angulo) * r, giro: -angulo + (i % 5 - 2) * .22 };
}

const SILUETAS = {
  clasico: { base: 1.75, alto: 4.6, pisos: 10, n: 7000 },
  delgado: { base: 1.25, alto: 4.75, pisos: 13, n: 5500 },
  frondoso: { base: 1.95, alto: 4.45, pisos: 7, n: 9500 },
};
const BLANCO = new THREE.Color('#fff');
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Retoca el sombreado justo antes de calcular la luz (ya se conocen el color, la normal y la rugosidad).
function retocar(material, glsl, clave) {
  material.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${glsl}`);
  };
  material.customProgramCacheKey = () => clave;
  return material;
}

// Cómo se ve cada textura. El color va en cada adorno; «aclarar» lo acerca al blanco y «motas» le pone algodón.
const ACABADOS = {
  brillante: { crear: () => new THREE.MeshStandardMaterial({ metalness: .85, roughness: .16 }) },
  mate: { crear: () => new THREE.MeshStandardMaterial({ metalness: 0, roughness: .85 }) },
  cristal: {
    // Vidrio de color: casi opaco en los bordes, algo transparente al centro y con reflejos fuertes.
    crear: () => retocar(new THREE.MeshPhysicalMaterial({ roughness: .04, metalness: .1, transparent: true, clearcoat: 1, clearcoatRoughness: 0, envMapIntensity: 2.5 }), `
      float borde = pow(1. - abs(dot(normal, normalize(vViewPosition))), 1.5);
      diffuseColor.a = mix(.78, 1., borde);
      totalEmissiveRadiance += diffuseColor.rgb * (.22 + .5 * borde);`, 'cristal'),
  },
  // Terciopelo: oscuro de frente y con un borde que brilla, como la tela al darle la luz de lado.
  terciopelo: {
    crear: () => retocar(new THREE.MeshStandardMaterial({ metalness: 0, roughness: 1 }), `
      float borde = pow(1. - abs(dot(normal, normalize(vViewPosition))), 1.6);
      vec3 tela = diffuseColor.rgb;
      totalEmissiveRadiance += tela * borde * 2.4;
      diffuseColor.rgb = tela * tela * (.2 + .5 * borde);`, 'terciopelo'),
  },
  // Algodón: motas suaves con un borde claro y difuso, como una bola de algodón a contraluz.
  algodon: {
    crear: () => retocar(new THREE.MeshStandardMaterial({ roughness: 1 }), `
      float borde = pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.5);
      totalEmissiveRadiance += mix(diffuseColor.rgb, vec3(1.), .5) * borde * .7;`, 'algodon'),
    aclarar: .3, motas: 'algodon',
  },
  // Nevado: nieve en las caras que miran hacia arriba, sea cual sea la forma.
  nieve: {
    crear: () => retocar(new THREE.MeshStandardMaterial({ metalness: .35, roughness: .35 }), `
      float nevado = smoothstep(.1, .5, (vec4(normal, 0.) * viewMatrix).y);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.94, .96, 1.), nevado);
      roughnessFactor = mix(roughnessFactor, .95, nevado);`, 'nevado'),
  },
};
const MOTAS = {
  algodon: { cuantas: 48, crear: () => new THREE.SphereGeometry(1, 6, 4) },
};

function contornoEstrella(fuera, dentro) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? dentro : fuera, a = Math.PI / 2 + i * Math.PI / 5;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}
function contornoCorazon() {
  const s = new THREE.Shape();
  s.moveTo(0, -1);
  s.bezierCurveTo(-.35, -.62, -1, -.25, -1, .25); s.bezierCurveTo(-1, .78, -.38, 1, 0, .55);
  s.bezierCurveTo(.38, 1, 1, .78, 1, .25); s.bezierCurveTo(1, -.25, .35, -.62, 0, -1);
  return s;
}
const extruir = (contorno, fondo) => new THREE.ExtrudeGeometry(contorno,
  { depth: fondo, bevelSize: fondo * .45, bevelThickness: fondo * .5, bevelSegments: 3, curveSegments: 20 }).center();

function geometriaCopo() {
  const partes = [new THREE.CylinderGeometry(.22, .22, .12, 6).rotateX(Math.PI / 2)];
  for (let k = 0; k < 6; k++) {
    const giro = new THREE.Matrix4().makeRotationZ(k * Math.PI / 3);
    partes.push(new THREE.BoxGeometry(.13, 1, .1).translate(0, .5, 0).applyMatrix4(giro));
    for (const lado of [-1, 1])
      partes.push(new THREE.BoxGeometry(.09, .36, .08).translate(0, .18, 0).rotateZ(lado * .8).translate(0, .52, 0).applyMatrix4(giro));
  }
  return mergeGeometries(partes);
}

// Puntos que dan vueltas alrededor de una curva: rayas del bastón y hebras del cordón.
function helice(curva, radio, vueltas, fase, pasos = 160) {
  const marcos = curva.computeFrenetFrames(pasos, false);
  return new THREE.CatmullRomCurve3(Array.from({ length: pasos + 1 }, (_, i) => {
    const a = i / pasos * vueltas * Math.PI * 2 + fase;
    return curva.getPointAt(i / pasos)
      .addScaledVector(marcos.normals[i], Math.cos(a) * radio).addScaledVector(marcos.binormals[i], Math.sin(a) * radio);
  }));
}

function geometriasBaston() {
  const camino = new THREE.CurvePath();
  camino.add(new THREE.LineCurve3(V(0, -1, 0), V(0, .4, 0)));
  camino.add(new THREE.CubicBezierCurve3(V(0, .4, 0), V(0, .98, 0), V(.62, .98, 0), V(.62, .45, 0)));
  const rayas = [0, Math.PI].map((fase) => new THREE.TubeGeometry(helice(camino, .1, 7, fase), 220, .05, 6));
  return { cuerpo: new THREE.TubeGeometry(camino, 80, .13, 14), rayas: mergeGeometries(rayas) };
}

const FORMAS_ADORNO = {
  esfera: { crear: () => new THREE.SphereGeometry(1, 28, 20), tamano: 1 },
  estrella: { crear: () => extruir(contornoEstrella(1, .45), .3), tamano: 1.5, plano: true },
  campana: {
    crear: () => new THREE.LatheGeometry([[0, -.55], [.9, -.72], [1, -.7], [.95, -.6], [.75, -.4], [.6, -.05], [.52, .4], [.45, .75], [.3, .95], [0, 1.02]]
      .map(([x, y]) => new THREE.Vector2(x, y)), 32).translate(0, -.15, 0),
    tamano: 1.35,
  },
  baston: { crear: geometriasBaston, tamano: 1.35 },
  copo: { crear: geometriaCopo, tamano: 1.7, plano: true },
  corazon: { crear: () => extruir(contornoCorazon(), .45), tamano: 1.35, plano: true },
};

function crearPunta(tipo, pintable) {
  if (tipo === 'mono') {
    const m = pintable(1, () => new THREE.MeshPhysicalMaterial({ roughness: .5, sheen: 1, sheenRoughness: .4, sheenColor: '#ffffff' }));
    const mono = new THREE.Group();
    for (const lado of [-1, 1]) {
      const lazo = new THREE.Mesh(new THREE.TorusGeometry(.17, .055, 12, 40), m);
      lazo.scale.set(1.25, .8, .7); lazo.position.x = lado * .2; lazo.rotation.z = lado * .35;
      const cola = new THREE.Mesh(new THREE.BoxGeometry(.11, .42, .03), m);
      cola.position.set(lado * .12, -.22, .02); cola.rotation.z = lado * .35;
      mono.add(lazo, cola);
    }
    mono.add(new THREE.Mesh(new THREE.SphereGeometry(.085, 16, 12), m));
    mono.position.y = -.08;
    return mono;
  }
  if (tipo === 'copo') {
    const copo = new THREE.Mesh(geometriaCopo(), new THREE.MeshStandardMaterial({
      color: '#eaf6ff', emissive: '#8fcaff', emissiveIntensity: 1.2, metalness: .4, roughness: .2 }));
    copo.scale.setScalar(.36);
    return copo;
  }
  return new THREE.Mesh(
    new THREE.ExtrudeGeometry(contornoEstrella(.3, .12), { depth: .02, bevelSize: .04, bevelThickness: .07, bevelSegments: 1 }),
    new THREE.MeshStandardMaterial({ color: '#e8b54a', emissive: '#ffab2e', emissiveIntensity: .12, metalness: .7, roughness: .3, flatShading: true }));
}

// Halo suave para luces y luna: un punto con degradado que se suma a lo que hay detrás.
// Sustituye al resplandor de pantalla completa (bloom), que era lo que más pesaba en gráficas integradas.
let texturaHalo = null;
export function halo() {
  if (!texturaHalo) {
    const lienzo = document.createElement('canvas');
    lienzo.width = lienzo.height = 64;
    const c = lienzo.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, '#fff'); g.addColorStop(.18, '#ffffffb0'); g.addColorStop(.45, '#ffffff30'); g.addColorStop(1, '#fff0');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    texturaHalo = new THREE.CanvasTexture(lienzo);
  }
  return texturaHalo;
}

function crearArbol(deco) {
  semilla = 7;                                             // mismas ramas cada vez que se reconstruye
  const { base: BASE, alto: ALTURA, pisos: PISOS, n } = SILUETAS[deco.forma];
  const arbol = new THREE.Group(), pinturas = [];
  const matriz = new THREE.Object3D(), tono = new THREE.Color();
  // Registra un material cuyo color sale de los colores de adornos (indice -1: blanco).
  const pintable = (indice, crear, aclarar = 0, oscurecer = 1, extra) => {
    const m = crear();
    pinturas.push((bolas) => {
      m.color.set(indice < 0 ? '#f4f2ee' : bolas[indice]).lerp(BLANCO, aclarar).multiplyScalar(oscurecer);
      extra?.(m);
    });
    return m;
  };

  const brillos = new Float32Array(n), nevadas = new Float32Array(n);
  const aguja = new THREE.ConeGeometry(.03, .52, 4).rotateX(Math.PI / 2);
  const agujas = new THREE.InstancedMesh(aguja, new THREE.MeshLambertMaterial(), n);
  for (let i = 0; i < n; i++) {
    const t = 1 - Math.sqrt(1 - i / n * .997);             // más ramas abajo, donde hay más superficie
    const piso = (t * PISOS) % 1;                          // cada falda se cierra hacia arriba
    const hondo = azar();                                  // 0 = interior, 1 = punta
    const r = (1 - t * .97) * BASE * (1.1 - piso * .36) * (.72 + hondo * .28);
    const a = i * 2.39996 + azar() * .3;
    matriz.position.set(Math.cos(a) * r, SUELO_ARBOL + t * ALTURA, Math.sin(a) * r);
    matriz.lookAt(Math.cos(a) * (r + 1), matriz.position.y - .5 + azar() * .35, Math.sin(a) * (r + 1));
    matriz.scale.setScalar(.5 + (1 - t) * .7);
    matriz.updateMatrix(); agujas.setMatrixAt(i, matriz.matrix);
    brillos[i] = .16 + hondo ** 2 * .6 + (1 - piso) * .24;
    nevadas[i] = deco.nieve && hondo > .8 && azar() < .2 ? .35 + azar() * .2 : 0;   // apenas un polvo en algunas puntas   // nieve en las puntas de las ramas
  }
  agujas.castShadow = agujas.receiveShadow = true;
  // Un cono oscuro por dentro evita que se vea a través de las ramas.
  // Más bajo que el árbol y del mismo color, en sombra: así la punta es solo ramas y no se ve un palo en medio.
  const nucleo = new THREE.Mesh(new THREE.ConeGeometry(BASE * .64, ALTURA * .84, 40), new THREE.MeshLambertMaterial());
  nucleo.position.y = SUELO_ARBOL + ALTURA * .42;
  const tronco = new THREE.Mesh(new THREE.CylinderGeometry(.16, .21, 1, 20), new THREE.MeshStandardMaterial({ color: '#3a2c24', roughness: .9 }));
  tronco.position.y = .4; tronco.castShadow = true;
  arbol.add(agujas, nucleo, tronco);

  // Nieve: montoncitos aplanados apoyados encima de cada falda, más en el borde, donde las ramas sobresalen.
  if (deco.nieve) {
    const cuantos = Math.round(1600 * BASE / 1.75), montones = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshStandardMaterial({ color: '#f4f8ff', roughness: .85, emissive: '#cfe2ff', emissiveIntensity: .12, flatShading: true }), cuantos);
    for (let i = 0; i < cuantos; i++) {
      const falda = Math.floor(azar() * PISOS * .97), dentro = azar() ** 1.6;   // 0 = borde de la falda
      const t = (falda + .04 + dentro * .55) / PISOS, piso = (t * PISOS) % 1;
      const r = (1 - t * .97) * BASE * (1.1 - piso * .36) * (.98 - dentro * .3), a = azar() * Math.PI * 2;
      const tam = (.07 + azar() * .07) * (1 - t * .45);
      matriz.position.set(Math.cos(a) * r, SUELO_ARBOL + t * ALTURA + tam * .2, Math.sin(a) * r);
      matriz.rotation.set((azar() - .5) * .3, -a, (azar() - .5) * .3);
      matriz.scale.set(tam * 1.3, tam * .45, tam);
      matriz.updateMatrix(); montones.setMatrixAt(i, matriz.matrix);
    }
    montones.receiveShadow = true;
    arbol.add(montones);
    matriz.rotation.set(0, 0, 0); matriz.scale.setScalar(1);
  }

  const superficie = (t, a, fuera) => {
    const r = (1 - t * .97) * BASE * (1.1 - ((t * PISOS) % 1) * .3) + fuera;
    return V(Math.cos(a) * r, SUELO_ARBOL + t * ALTURA - .1, Math.sin(a) * r);
  };

  // Adornos: las formas elegidas se turnan, con tres colores y la textura elegida.
  // Un InstancedMesh por forma: pocas llamadas de dibujo aunque haya muchos adornos.
  const acabado = ACABADOS[deco.textura], cuerpo = acabado.crear();
  const TOTAL = Math.round(42 * BASE / 1.75), porForma = Object.fromEntries(deco.adornos.map((f) => [f, []]));
  for (let i = 0; i < TOTAL; i++) {
    const forma = deco.adornos[i % deco.adornos.length], { tamano, plano } = FORMAS_ADORNO[forma];
    const t = 1 - Math.sqrt(1 - (i + .5) / TOTAL * .9);
    const a = i * 2.39996 + .6, sitio = superficie(t, a, .05);
    matriz.position.copy(sitio);
    matriz.scale.setScalar((.1 + (i % 4) * .018) * (1 - t * .35) * tamano);
    if (plano) matriz.lookAt(sitio.x * 2, sitio.y, sitio.z * 2);   // de frente hacia afuera
    else matriz.rotation.set(0, -a + Math.PI / 2, (azar() - .5) * .3);
    matriz.updateMatrix();
    porForma[forma].push({ m: matriz.matrix.clone(), indice: i % 3 });
  }
  const lotes = [], motas = [], mota = acabado.motas && MOTAS[acabado.motas];
  const local = new THREE.Matrix4(), giro = new THREE.Quaternion(), punto = V(0, 0, 0), normal = V(0, 0, 0);
  for (const [forma, items] of Object.entries(porForma)) {
    if (!items.length) continue;
    const geo = FORMAS_ADORNO[forma].crear();
    const partes = forma === 'baston' ? [[geo.cuerpo, (i) => i], [geo.rayas, (i) => (i === 2 ? 0 : -1)]] : [[geo, (i) => i]];
    for (const [g, color] of partes) {
      const im = new THREE.InstancedMesh(g, cuerpo, items.length);
      items.forEach((it, j) => im.setMatrixAt(j, it.m));
      im.castShadow = true;
      lotes.push([im, items.map((it) => [color(it.indice), 1])]);
      arbol.add(im);
    }
    if (!mota) continue;
    // Algodón: motas pequeñas repartidas por la superficie de cada adorno.
    const muestreo = new MeshSurfaceSampler(new THREE.Mesh(partes[0][0].index ? partes[0][0].toNonIndexed() : partes[0][0])).build();
    const sitios = Array.from({ length: mota.cuantas }, () => {
      muestreo.sample(punto, normal);
      const r = .17 + azar() * .14;
      return [local.compose(punto.clone().addScaledVector(normal, r * .35), giro.identity(), V(r, r, r)).clone(), .92 + azar() * .1];
    });
    for (const it of items) for (const [m, luz] of sitios) motas.push([it.m.clone().multiply(m), it.indice, luz]);
  }
  if (motas.length) {
    const im = new THREE.InstancedMesh(mota.crear(), cuerpo, motas.length);
    motas.forEach(([m], j) => im.setMatrixAt(j, m));
    lotes.push([im, motas.map(([, indice, luz]) => [indice, luz])]);
    arbol.add(im);
  }
  const pasta = new THREE.Color();
  pinturas.push((bolas) => {
    for (const [im, colores] of lotes) {
      colores.forEach(([indice, luz], j) => im.setColorAt(j,
        pasta.set(indice < 0 ? '#f4f2ee' : bolas[indice]).lerp(BLANCO, acabado.aclarar ?? 0).multiplyScalar(luz)));
      im.instanceColor.needsUpdate = true;
    }
  });

  const radioEn = (t) => (1 - t * .97) * BASE * 1.06;
  const VUELTAS = Math.PI * 15;
  const guia = (t) => {                                    // la guirnalda cuelga un poco entre vuelta y vuelta
    const r = radioEn(t) + .07, a = t * VUELTAS;
    return V(Math.cos(a) * r, SUELO_ARBOL + t * ALTURA - .05 + Math.sin(a * 5) * .035, Math.sin(a) * r);
  };
  const curva = new THREE.CatmullRomCurve3(Array.from({ length: 400 }, (_, i) => guia(i / 399 * .95)));
  arbol.add(new THREE.Mesh(new THREE.TubeGeometry(curva, 900, .007, 5), new THREE.MeshStandardMaterial({ color: '#15201a', roughness: .8 })));
  const luces = new THREE.InstancedMesh(new THREE.SphereGeometry(.036, 10, 8), new THREE.MeshBasicMaterial({ toneMapped: false }), 190);
  matriz.rotation.set(0, 0, 0); matriz.scale.setScalar(1);
  for (let i = 0; i < luces.count; i++) {
    matriz.position.copy(guia((1 - Math.sqrt(1 - i / luces.count * .99)) * .95)); matriz.updateMatrix();
    luces.setMatrixAt(i, matriz.matrix);
  }
  // Cada foco lleva un halo detrás, en una sola llamada de dibujo para todos.
  const sitiosLuz = new Float32Array(luces.count * 3), coloresHalo = new Float32Array(luces.count * 3);
  for (let i = 0; i < luces.count; i++) guia((1 - Math.sqrt(1 - i / luces.count * .99)) * .95).toArray(sitiosLuz, i * 3);
  const halos = new THREE.Points(new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(sitiosLuz, 3)).setAttribute('color', new THREE.BufferAttribute(coloresHalo, 3)),
  new THREE.PointsMaterial({ size: .75, map: halo(), vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  let paleta = [new THREE.Color('#ffb84d')];
  const parpadear = (s) => {
    for (let i = 0; i < luces.count; i++) {
      const brillo = 1 + .45 * Math.sin(s * 1.3 + i * 1.9);
      // El foco, casi blanco en el centro como una bombilla; el halo, del color de la luz.
      luces.setColorAt(i, tono.copy(paleta[i % paleta.length]).lerp(BLANCO, .45).multiplyScalar(.75 + .35 * brillo));
      tono.copy(paleta[i % paleta.length]).multiplyScalar(.75 * brillo).toArray(coloresHalo, i * 3);
    }
    luces.instanceColor.needsUpdate = true; halos.geometry.attributes.color.needsUpdate = true;
  };
  parpadear(0); arbol.add(luces, halos);

  // Guirnalda de adorno: menos vueltas que las luces y colgando en curvas.
  if (deco.guirnalda !== 'ninguna') {
    const caida = (t) => {
      const a = t * Math.PI * 7 + 1.3, r = radioEn(t) + .1;
      return V(Math.cos(a) * r, SUELO_ARBOL + t * ALTURA - Math.abs(Math.sin(a * 2)) * .17, Math.sin(a) * r);
    };
    const via = new THREE.CatmullRomCurve3(Array.from({ length: 300 }, (_, i) => caida(.05 + i / 299 * .82)));
    if (deco.guirnalda === 'cordon') {
      for (const [indice, fase] of [[0, 0], [1, Math.PI]]) arbol.add(new THREE.Mesh(
        new THREE.TubeGeometry(helice(via, .018, 160, fase, 1600), 2400, .02, 5),
        pintable(indice, () => new THREE.MeshStandardMaterial({ metalness: .4, roughness: .45 }))));
    } else if (deco.guirnalda === 'perlas') {
      const cuantas = Math.floor(via.getLength() / .075);
      const perlas = new THREE.InstancedMesh(new THREE.SphereGeometry(.035, 14, 10),
        new THREE.MeshPhysicalMaterial({ color: '#f5efe6', roughness: .22, clearcoat: 1, sheen: .6, sheenColor: '#ffd9ec' }), cuantas);
      for (let i = 0; i < cuantas; i++) { matriz.position.copy(via.getPointAt(i / cuantas)); matriz.updateMatrix(); perlas.setMatrixAt(i, matriz.matrix); }
      arbol.add(perlas);
    } else {
      const hebras = 2500;
      const oropel = new THREE.InstancedMesh(new THREE.BoxGeometry(.006, .1, .022),
        pintable(0, () => new THREE.MeshStandardMaterial({ metalness: 1, roughness: .22 }), .15), hebras);
      for (let i = 0; i < hebras; i++) {
        matriz.position.copy(via.getPointAt(azar())).add(V(azar() - .5, azar() - .5, azar() - .5).multiplyScalar(.07));
        matriz.rotation.set(azar() * 6.3, azar() * 6.3, azar() * 6.3); matriz.updateMatrix();
        oropel.setMatrixAt(i, matriz.matrix);
      }
      arbol.add(oropel);
    }
  }

  const punta = crearPunta(deco.punta, pintable);
  punta.position.y += SUELO_ARBOL + ALTURA + .2; punta.position.z = -.01;
  arbol.add(punta);

  const pintar = (clave, elegida) => {
    const color = coloresDelArbol(clave)[0], bolas = coloresDeAdornos(clave, elegida);
    for (let i = 0; i < n; i++) agujas.setColorAt(i, tono.set(color).lerp(BLANCO, nevadas[i]).multiplyScalar(brillos[i]));
    agujas.instanceColor.needsUpdate = true;
    nucleo.material.color.set(color).multiplyScalar(.35);
    pinturas.forEach((p) => p(bolas));
  };
  const encender = (deco) => { paleta = coloresDeLuces(deco).map((c) => new THREE.Color(c).multiplyScalar(deco.intensidad / 100)); parpadear(0); };
  return { arbol, agujas, punta, parpadear, pintar, encender, paleta: () => paleta };
}

// Charco de luz que se funde con el fondo: sin línea de horizonte.
function crearSuelo() {
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = 512;
  const c = lienzo.getContext('2d'), g = c.createRadialGradient(256, 256, 0, 256, 256, 256);
  g.addColorStop(0, '#fff'); g.addColorStop(.45, '#b0b0b0'); g.addColorStop(.75, '#383838'); g.addColorStop(1, '#000');
  c.fillStyle = g; c.fillRect(0, 0, 512, 512);
  const suelo = new THREE.Mesh(new THREE.CircleGeometry(1, 96),
    new THREE.MeshLambertMaterial({ color: '#3d3833', transparent: true, alphaMap: new THREE.CanvasTexture(lienzo) }));
  suelo.rotation.x = -Math.PI / 2; suelo.receiveShadow = true;
  return suelo;
}

function crearNieve() {
  const puntos = new Float32Array(360 * 3);
  for (let i = 0; i < puntos.length; i += 3) { puntos[i] = (azar() - .5) * 18; puntos[i + 1] = azar() * 9; puntos[i + 2] = (azar() - .5) * 18; }
  const geometria = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(puntos, 3));
  const nieve = new THREE.Points(geometria, new THREE.PointsMaterial({ color: '#fff', size: .035, transparent: true, opacity: .55, depthWrite: false }));
  return { nieve, caer: (dt) => {
    for (let i = 1; i < puntos.length; i += 3) { puntos[i] -= dt * (.25 + (i % 7) * .04); if (puntos[i] < 0) puntos[i] = 9; }
    geometria.attributes.position.needsUpdate = true;
  } };
}

export function crearEscena(lienzo, { alElegir }) {
  const render = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true, powerPreference: 'high-performance' });
  render.shadowMap.enabled = true;
  render.shadowMap.autoUpdate = false;       // la luz y el árbol no se mueven: solo se recalcula si cambia un regalo
  render.toneMapping = THREE.NeutralToneMapping;          // respeta más los colores que ACES, que los apaga
  render.toneMappingExposure = 1.05;

  const escena = new THREE.Scene();
  escena.background = new THREE.Color(FONDO);
  const pmrem = new THREE.PMREMGenerator(render);
  escena.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
  escena.environmentIntensity = .3;

  const foco = new THREE.SpotLight('#ffe9cc', 290, 0, .62, .8);
  foco.position.set(5, 11, 7); foco.target.position.set(0, 1, 0);
  foco.castShadow = true; foco.shadow.mapSize.set(2048, 2048); foco.shadow.bias = -.0005; foco.shadow.normalBias = .02;
  const contra = new THREE.DirectionalLight('#fff', 2.2);
  contra.position.set(-5, 5, -7);
  const suelo = crearSuelo();
  const { nieve, caer } = crearNieve();
  escena.add(new THREE.HemisphereLight('#fff1dc', '#5a4632', .7), foco, foco.target, contra, suelo, nieve);
  // Luz de luna y niebla existen siempre (apagadas en «noche»): cambiar de escenario no recompila los materiales.
  const luzArbol = new THREE.PointLight('#ffb84d', 0, 7, 1.2);   // el brillo de las luces sobre las ramas
  luzArbol.position.set(0, 2.3, 0);
  escena.add(luzArbol);
  const luna = new THREE.DirectionalLight('#a9b8e0', 0);
  luna.position.set(-32, 30, -44);
  escena.add(luna);
  escena.fog = new THREE.Fog('#000', 500, 1000);
  let fondo = null, tipoFondo = 'noche';
  function ponerFondo(tipo) {
    if (fondo) liberar(fondo.grupo);
    fondo = crearFondo(tipo); tipoFondo = tipo;
    if (fondo) escena.add(fondo.grupo);
    document.body.classList.toggle('con-fondo', !!fondo);   // sombra detrás del texto solo sobre escenarios claros
    const [color, cerca, lejos] = fondo?.niebla ?? ['#000', 500, 1000];
    escena.fog.color.set(color); escena.fog.near = cerca; escena.fog.far = lejos;
    luna.color.set(fondo?.luna[0] ?? '#fff'); luna.intensity = fondo?.luna[1] ?? 0;
    suelo.material.color.set(fondo?.suelo ?? '#3d3833');
    render.shadowMap.needsUpdate = true;
  }

  // El árbol se rehace solo si cambia su forma o sus adornos; color y luces se cambian encima.
  let actual = null, firma = '';
  function decorar(tono, parcial) {
    const deco = completarDecoracion(parcial);
    const nueva = JSON.stringify([deco.forma, deco.adornos, deco.textura, deco.punta, deco.guirnalda, deco.nieve]);
    if (nueva !== firma) {
      if (actual) liberar(actual.arbol);
      actual = crearArbol(deco); firma = nueva;
      escena.add(actual.arbol); render.shadowMap.needsUpdate = true;
    }
    if (deco.fondo !== tipoFondo) ponerFondo(deco.fondo);
    actual.pintar(tono, deco); actual.encender(deco);
    const paleta = actual.paleta();
    luzArbol.color.setRGB(0, 0, 0);
    for (const c of paleta) luzArbol.color.add(c);
    luzArbol.color.multiplyScalar(1 / paleta.length);
    luzArbol.intensity = 9;
    contra.color.set(coloresDelArbol(tono)[0]);
  }
  decorar('pino', {});

  const camara = new THREE.PerspectiveCamera(32, 1, .1, 160);   // el cielo de los escenarios mide 70 de radio
  camara.position.set(0, 4.6, 13);
  escena.add(camara);
  const control = new OrbitControls(camara, lienzo);
  Object.assign(control, { enablePan: false, enableZoom: false, enableDamping: true, minPolarAngle: .9, maxPolarAngle: 1.5, autoRotate: !quieto, autoRotateSpeed: .5 });
  control.target.set(0, 2.25, 0);

  // Calidad adaptable: si va lento, se baja la resolución un escalón (nunca se vuelve a subir, para no oscilar).
  // El último escalón también quita las sombras.
  const NIVELES = [{ pixeles: 2.4e6 }, { pixeles: 1.5e6 }, { pixeles: 1e6 }, { pixeles: .45e6, sinSombras: true }];
  const fija = new URLSearchParams(location.search).get('calidad');   // ?calidad=2 deja ese escalón fijo, para probar
  // Sin tarjeta gráfica (el navegador dibuja con el procesador) se empieza directo en lo más bajo.
  const datosGpu = render.getContext().getExtension('WEBGL_debug_renderer_info');
  const gpu = datosGpu ? render.getContext().getParameter(datosGpu.UNMASKED_RENDERER_WEBGL) : 'desconocida';
  const sinGpu = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu);
  let nivel = fija !== null ? Number(fija) || 0 : sinGpu ? 3 : 0;
  nivel = Math.min(Math.max(nivel, 0), NIVELES.length - 1);
  function aplicarCalidad() {
    if (NIVELES[nivel].sinSombras && render.shadowMap.enabled) {
      render.shadowMap.enabled = false;
      escena.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    }
  }
  aplicarCalidad();
  // ?fps muestra cuadros por segundo, escalón de calidad y la gráfica que usa el navegador.
  const contador = new URLSearchParams(location.search).has('fps') && Object.assign(document.createElement('p'), { className: 'contador-fps' });
  if (contador) document.body.append(contador);
  let cuadrosSegundo = 0, inicioSegundo = performance.now();
  function contar() {
    cuadrosSegundo++;
    const ahora = performance.now();
    if (ahora - inicioSegundo < 1000) return;
    contador.textContent = `${Math.round(cuadrosSegundo * 1000 / (ahora - inicioSegundo))} fps · calidad ${nivel} de 3 · ${gpu}`;
    cuadrosSegundo = 0; inicioSegundo = ahora;
  }
  let suma = 0, cuenta = 0, malas = 0;
  function medir(d) {
    if (fija !== null || d > .25) return;                   // fija, o pestaña en segundo plano: no cuenta
    suma += d;
    if (++cuenta < 40) return;
    const media = suma / cuenta;
    suma = cuenta = 0;
    // Dos tandas seguidas por debajo de ~45 cuadros por segundo: un escalón menos.
    if (media > 1 / 45 && nivel < NIVELES.length - 1) {
      if (++malas >= 2) { nivel++; malas = 0; aplicarCalidad(); encuadrar(); }
    } else malas = 0;
  }

  const regalos = new Map();
  let muestra = null, vista = 'arbol', columnas = 0;

  function encuadrar() {
    const w = innerWidth, h = innerHeight, movil = w <= 700;
    render.setPixelRatio(Math.min(devicePixelRatio, 1.5, Math.sqrt(NIVELES[nivel].pixeles / (w * h))));
    render.setSize(w, h, false);
    camara.aspect = w / h;
    // Hueco libre de texto y panel, en píxeles: ahí se centra el árbol.
    const panel = vista === 'panel';
    const ancho = movil ? w : panel ? w - 452 : w - Math.min(w * .44, vista === 'inicio' ? 600 : 480);
    const alto = movil ? h * { panel: .36, inicio: .42, arbol: .62 }[vista] : h;
    const x = movil || panel ? ancho / 2 : w - ancho / 2;
    camara.setViewOffset(w, h, w / 2 - x, h / 2 - alto / 2, w, h);
    const radio = Math.max(2.9, radioDe(columnas) + .5);
    const tangente = Math.tan(camara.fov * Math.PI / 360);
    const distancia = Math.max(3.65 / (tangente * alto / h), radio / (tangente * ancho / h)) + radio * .35;
    suelo.scale.setScalar(radio * 2.6);
    camara.position.sub(control.target).setLength(distancia).add(control.target);
    if (muestra) {
      const cerca = distancia * .45;
      muestra.position.set(0, -cerca * tangente * alto / h * .42, -cerca);
      muestra.scale.setScalar(cerca * tangente * Math.min(alto, ancho) / h * .62);
    }
  }
  addEventListener('resize', encuadrar);

  let inicio = null;
  const rayo = new THREE.Raycaster();
  lienzo.addEventListener('pointerdown', (e) => { inicio = [e.clientX, e.clientY]; });
  lienzo.addEventListener('pointerup', (e) => {
    if (!inicio || Math.hypot(e.clientX - inicio[0], e.clientY - inicio[1]) > 6) return;
    rayo.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), camara);
    const [toque] = rayo.intersectObjects([actual.agujas, ...regalos.values()]);
    let objeto = toque?.object;
    while (objeto && !objeto.userData.id) objeto = objeto.parent;
    const id = objeto?.userData.id;
    if (id) alElegir(id);
  });

  const reloj = new THREE.Timer();
  render.setAnimationLoop((ms) => {
    reloj.update(ms);
    const dt = Math.min(reloj.getDelta(), .05);
    medir(reloj.getDelta());
    if (contador) contar();
    if (!quieto) { actual.parpadear(reloj.getElapsed()); caer(dt); fondo?.animar?.(reloj.getElapsed()); }
    if (muestra && !quieto) muestra.rotation.y += dt * .6;
    actual.punta.rotation.y += quieto ? 0 : dt * .5;
    for (const g of regalos.values()) {
      const u = g.userData;
      const cayendo = g.position.y > u.suelo;
      if (cayendo || u.espera !== undefined && u.abierto !== 1) render.shadowMap.needsUpdate = true;
      if (cayendo) { u.v += dt * 14; g.position.y = Math.max(u.suelo, g.position.y - u.v * dt); }
      if (u.espera === undefined || u.abierto === 1) continue;
      if ((u.espera -= dt) > 0) continue;
      u.abierto = quieto ? 1 : Math.min(1, (u.abierto ?? 0) + dt * 1.6);
      const p = 1 - (1 - u.abierto) ** 3;                  // la tapa sube y queda ladeada
      u.tapa.position.set(p * .16, p * .3, 0); u.tapa.rotation.z = -p * .42;
    }
    control.update(dt);
    render.render(escena, camara);
  });
  encuadrar();

  return {
    // «para» es el nombre del dueño, para las etiquetas.
    poner(lista, para = '') {
      const primera = regalos.size === 0, alturas = new Map();
      lista.forEach((datos, i) => {
        const { columna, piso } = lugarDe(i), base = alturas.get(columna) ?? 0, escala = .86 ** piso;
        alturas.set(columna, base + alturaDe(datos.forma) * escala);
        columnas = Math.max(columnas, columna + 1);
        if (regalos.has(datos.id)) return;
        const g = crearRegalo({ ...datos, para }), { x, z, giro } = sitio(columna);
        // Encima de otro: un poco más chico y girado, para que se vea apilado a mano.
        g.scale.setScalar(escala);
        g.position.set(x, primera || quieto ? base : base + 5, z); g.rotation.y = giro + piso * .7; g.userData.v = 0; g.userData.suelo = base;
        regalos.set(datos.id, g); escena.add(g); render.shadowMap.needsUpdate = true;
      });
      encuadrar();
    },
    previsualizar(datos) {
      const giro = muestra?.rotation.y ?? .6;
      if (muestra) liberar(muestra);
      muestra = datos && crearRegalo(datos);
      if (muestra) { muestra.rotation.set(.32, giro, 0); camara.add(muestra); }
      encuadrar();
    },
    abrir(ids) { ids.forEach((id, i) => { const g = regalos.get(id); if (g) g.userData.espera ??= i * .09; }); },
    decorar,
    ver(nueva) { vista = nueva; encuadrar(); },
  };
}
