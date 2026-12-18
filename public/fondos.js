// Escenarios alrededor del árbol, hechos con geometría simple: no se descarga ningún archivo.
// Todo queda lejos (más de 11 unidades del centro) para no chocar con los regalos.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { halo } from './escena.js';

let semilla = 11;
const azar = () => { semilla = (semilla * 16807) % 2147483647; return semilla / 2147483647; };
const NIEVE = '#e6ecf6';

// Geometría sin índice y con un color por vértice, para juntar muchas piezas en una sola malla.
function pintada(geometria, color) {
  const g = geometria.index ? geometria.toNonIndexed() : geometria, c = new THREE.Color(color);
  const colores = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colores.length; i += 3) c.toArray(colores, i);
  g.setAttribute('color', new THREE.BufferAttribute(colores, 3));
  g.deleteAttribute('uv');
  return g;
}
const juntar = (partes, material) => new THREE.Mesh(mergeGeometries(partes), material);
const conColores = () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

// Cielo: degradado de horizonte a cénit y, si se pide, aurora boreal que se mueve.
function crearCielo(arriba, horizonte, aurora = false) {
  const material = new THREE.ShaderMaterial({
    uniforms: { arriba: { value: new THREE.Color(arriba) }, horizonte: { value: new THREE.Color(horizonte) }, tiempo: { value: 0 } },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform vec3 arriba, horizonte; uniform float tiempo; varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0., 1.);
        vec3 c = mix(horizonte, arriba, pow(h, .45));
        ${aurora ? `
        float az = atan(vDir.z, vDir.x), luz = 0.;
        for (int i = 0; i < 3; i++) {
          float f = float(i);
          float centro = .2 + .09 * f + .05 * sin(az * (2. + f) + tiempo * (.12 + .05 * f));
          float bajo = h < centro ? (.04 + .02 * f) : (.12 + .04 * f);      // la cortina cae larga hacia abajo
          float cortina = exp(-pow((h - centro) / bajo, 2.));
          float rayos = .5 + .5 * sin(az * (38. + 11. * f) + tiempo * .5 + sin(az * 6. + tiempo * .2) * 2.5);
          luz += cortina * (.45 + .55 * rayos) * (1. - .25 * f);
        }
        c += mix(vec3(.15, 1., .5), vec3(.6, .3, 1.), smoothstep(.22, .42, h)) * luz * .85 * smoothstep(0., .08, h);` : ''}
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const cielo = new THREE.Mesh(new THREE.SphereGeometry(70, 32, 16), material);
  cielo.renderOrder = -1;
  return cielo;
}

function crearEstrellas(cuantas) {
  const puntos = new Float32Array(cuantas * 3), v = new THREE.Vector3();
  for (let i = 0; i < cuantas; i++) {
    v.set(azar() - .5, .08 + azar() * .9, azar() - .5).normalize().multiplyScalar(66);
    v.toArray(puntos, i * 3);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(puntos, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: '#fff', size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: .8 }));
}

function crearLuna() {
  const luna = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 16), new THREE.MeshBasicMaterial({ color: '#fff3d6', fog: false }));
  const brillo = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo(), color: '#9fb0d8', fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  brillo.scale.setScalar(16); luna.add(brillo);
  luna.position.set(-32, 30, -44);
  return luna;
}

function crearSuelo(color) {
  const suelo = new THREE.Mesh(new THREE.CircleGeometry(68, 64), new THREE.MeshLambertMaterial({ color }));
  suelo.rotation.x = -Math.PI / 2; suelo.position.y = -.02;
  return suelo;
}

// Cordillera: conos irregulares con nieve por encima de una altura.
function crearMontanas(anillos, roca = '#3b4458') {
  const partes = [], c = new THREE.Color(), cRoca = new THREE.Color(roca), cNieve = new THREE.Color(NIEVE);
  for (const [distancia, cuantas, alto] of anillos) {
    for (let k = 0; k < cuantas; k++) {
      const h = alto * (.55 + azar() * .6), r = h * (.9 + azar() * .6), a = (k + azar() * .6) / cuantas * Math.PI * 2;
      const g = new THREE.ConeGeometry(r, h, 7, 5).toNonIndexed();
      const pos = g.attributes.position, colores = new Float32Array(pos.count * 3), cota = .45 + azar() * .2;
      // Vértices movidos con un ruido que depende de su sitio, para que las caras compartidas sigan unidas.
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), alto01 = (y + h / 2) / h;
        const ruido = Math.sin(x * 1.7 + z * 2.3) * Math.cos(z * 1.3 - x * .7) * r * .14 * (1 - alto01);
        pos.setXYZ(i, x + ruido, y + Math.sin(x * 3.1 + z * 1.9) * h * .04 * (1 - alto01), z - ruido);
        c.copy(alto01 > cota + Math.sin(x * 4 + z * 3) * .06 ? cNieve : cRoca).toArray(colores, i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(colores, 3)); g.deleteAttribute('uv');
      g.translate(Math.cos(a) * distancia, h / 2 - .3, Math.sin(a) * distancia);
      partes.push(g);
    }
  }
  return juntar(partes, conColores());
}

// Pino con tres pisos y un poco de nieve encima de cada uno; mide unas 2 unidades de alto.
function geometriaPino() {
  const partes = [pintada(new THREE.CylinderGeometry(.08, .11, .5, 6).translate(0, .25, 0), '#3a2a20')];
  for (let k = 0; k < 3; k++) {
    const r = .66 - k * .17, h = .8 - k * .1, y = .35 + k * .44;
    partes.push(pintada(new THREE.ConeGeometry(r, h, 7).translate(0, y + h / 2, 0), '#1c3a2b'));
    partes.push(pintada(new THREE.ConeGeometry(r * .5, h * .45, 7).translate(0, y + h * .79, 0), NIEVE));
  }
  return mergeGeometries(partes);
}
function crearPinos(cuantos, desde, hasta, tamano) {
  const pinos = new THREE.InstancedMesh(geometriaPino(), conColores(), cuantos), m = new THREE.Object3D();
  for (let i = 0; i < cuantos; i++) {
    const a = azar() * Math.PI * 2, d = desde + Math.sqrt(azar()) * (hasta - desde);
    m.position.set(Math.cos(a) * d, 0, Math.sin(a) * d);
    m.rotation.y = azar() * 6.3; m.scale.setScalar(tamano * (.7 + azar() * .7));
    m.updateMatrix(); pinos.setMatrixAt(i, m.matrix);
  }
  return pinos;
}

// Casitas de frente al árbol, con nieve en el techo y ventanas encendidas.
function crearPueblo() {
  const muros = [], techos = [], ventanas = [], oscuros = [];
  const COLORES = ['#8c3b32', '#3f5f86', '#a4723a', '#5d7a55', '#7a5a8a', '#b8a58a'];
  const casas = 16;
  for (let k = 0; k < casas; k++) {
    const a = (k + azar() * .5) / casas * Math.PI * 2, d = 16 + azar() * 7;
    const w = 2.2 + azar() * 1.2, h = 1.8 + azar() * .9, fondo = 2 + azar() * .8, techo = 1.1 + azar() * .5;
    const lugar = new THREE.Matrix4().makeRotationY(-a - Math.PI / 2).setPosition(Math.cos(a) * d, 0, Math.sin(a) * d);
    const poner = (lista, g) => lista.push(g.applyMatrix4(lugar));
    poner(muros, pintada(new THREE.BoxGeometry(w, h, fondo).translate(0, h / 2, 0), COLORES[k % COLORES.length]));
    // Techo a dos aguas: un prisma triangular algo más grande que la casa.
    const perfil = new THREE.Shape([new THREE.Vector2(-w / 2 - .25, 0), new THREE.Vector2(w / 2 + .25, 0), new THREE.Vector2(0, techo)]);
    poner(techos, pintada(new THREE.ExtrudeGeometry(perfil, { depth: fondo + .4, bevelEnabled: false }).translate(0, h, -fondo / 2 - .2), NIEVE));
    poner(oscuros, pintada(new THREE.BoxGeometry(.35, .9, .35).translate(w * .25, h + techo * .7, -fondo * .15), '#4a3a34'));
    poner(oscuros, pintada(new THREE.BoxGeometry(.6, 1.05, .05).translate(-w * .22, .52, fondo / 2 + .01), '#3a2a22'));
    // Ventanas en la fachada (hacia el árbol) y en un costado.
    for (const x of [w * .18, w * .38].slice(0, w > 2.7 ? 2 : 1))
      poner(ventanas, pintada(new THREE.PlaneGeometry(.42, .5).translate(x, h * .58, fondo / 2 + .02), '#fff'));
    poner(ventanas, pintada(new THREE.PlaneGeometry(.42, .5).rotateY(Math.PI / 2).translate(w / 2 + .02, h * .58, 0), '#fff'));
  }
  // Faroles entre las casas.
  for (let k = 0; k < 8; k++) {
    const a = (k + .5) / 8 * Math.PI * 2, d = 13.5, lugar = new THREE.Matrix4().makeTranslation(Math.cos(a) * d, 0, Math.sin(a) * d);
    oscuros.push(pintada(new THREE.CylinderGeometry(.05, .07, 2.4, 6).translate(0, 1.2, 0), '#22252b').applyMatrix4(lugar));
    ventanas.push(pintada(new THREE.SphereGeometry(.16, 10, 8).translate(0, 2.5, 0), '#fff').applyMatrix4(lugar));
  }
  const grupo = new THREE.Group();
  grupo.add(juntar(muros, conColores()), juntar(techos, conColores()), juntar(oscuros, conColores()),
    juntar(ventanas, new THREE.MeshBasicMaterial({ color: '#ffc46b', vertexColors: true })));
  return grupo;
}

// Cada escenario: qué piezas lleva, el color de la niebla (el del horizonte), la luz de luna y el color del suelo bajo el árbol.
const ESCENARIOS = {
  montanas: () => ({
    piezas: [crearCielo('#060b1c', '#3a4a6e'), crearEstrellas(700), crearLuna(), crearSuelo('#6f7a90'),
      crearMontanas([[50, 13, 22], [38, 10, 12]]), crearPinos(40, 20, 34, 1.6)],
    niebla: ['#3a4a6e', 34, 80], luna: ['#9fb4e6', .7], suelo: '#7d869a',
  }),
  pueblo: () => ({
    piezas: [crearCielo('#070a18', '#2a2f4a'), crearEstrellas(500), crearLuna(), crearSuelo('#6a7389'),
      crearPueblo(), crearPinos(45, 26, 40, 1.8), crearMontanas([[55, 12, 12]], '#2c3346')],
    niebla: ['#2a2f4a', 34, 80], luna: ['#a9b8e0', .55], suelo: '#7d869a',
  }),
  bosque: () => ({
    piezas: [crearCielo('#050a14', '#1e2b3a'), crearEstrellas(450), crearLuna(), crearSuelo('#66708a'), crearPinos(320, 11, 48, 2.1)],
    niebla: ['#1e2b3a', 30, 70], luna: ['#a6bde0', .6], suelo: '#7d869a',
  }),
  aurora: () => {
    const cielo = crearCielo('#030812', '#0d1f2c', true);
    return {
      piezas: [cielo, crearEstrellas(900), crearSuelo('#5f7280'), crearMontanas([[52, 14, 9]], '#1a2430'), crearPinos(70, 22, 40, 1.7)],
      niebla: ['#0d1f2c', 34, 80], luna: ['#7dffc4', .45], suelo: '#74858c',
      animar: (s) => { cielo.material.uniforms.tiempo.value = s; },
    };
  },
};

export function crearFondo(tipo) {
  if (!ESCENARIOS[tipo]) return null;                       // «noche»: el fondo oscuro de siempre
  semilla = 11;                                             // el mismo escenario cada vez
  const { piezas, ...resto } = ESCENARIOS[tipo](), grupo = new THREE.Group();
  grupo.add(...piezas);
  return { grupo, ...resto };
}
