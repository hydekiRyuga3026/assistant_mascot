import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createVtuberAnimator } from "./vtuber_anim.mjs";

// =====================
// Config
// =====================
const ROOM_URL = "./assets/Room_Export.glb";

const params = new URLSearchParams(window.location.search);
const pathLower = window.location.pathname.toLowerCase();
const APP_MODE = (params.get("mode") === "room" || pathLower.endsWith("/room.html") || pathLower.endsWith("room.html"))
  ? "room"
  : "assistant";
const APP_TITLE = APP_MODE === "room" ? "Asistente Base — Modo Room" : "Asistente Base — Modo Avatar";
document.title = APP_TITLE;

const ASSISTANT_WORLD = {
  width: 4.6,
  depth: 3.8,
  height: 2.5,
};

// VTuber / Avatar VRM
const VTUBER_AUTO_URL = "./assets/AvatarSample_A.vrm"; // si existe, se intenta cargar al iniciar
const VTUBER_HEIGHT_M = 1.558;     // 155.8 cm (tu modelo)
const WORLD_ASSUMED_HEIGHT_M = 2.5; // altura base del mundo para escalar al avatar
let VTUBER_YAW_OFFSET = Math.PI;   // si mira al revés, cambia a 0
const TURN_SPEED = 7.5;            // giro suave (rad/s)


// Avatar
const AVATAR_BASE_HEIGHT = 0.9; // cilindro
const AVATAR_BASE_RADIUS = 0.22;
let AVATAR_OFFSET_Y = 0.06;

// “Cuerpo” del agente para navegación
const AGENT_RADIUS = 0.30;  // radio en mundo
const AGENT_HEIGHT = 1.30;  // altura aprox

// Navegación (grilla)
const GRID_TARGET_CELLS = 78;     // ~cuantas celdas queremos en el eje mayor
const FLOOR_TOL = 0.18;           // tolerancia para reconocer piso
const MAX_SLOPE_DOT = 0.55;       // dot(up, normal) mínimo (0.55~56°)

// Movimiento
const MOVE_SPEED = 1.35;
const WAYPOINT_EPS = 0.14;

// Cámara
const WHEEL_ZOOM_SPEED = 4.0;
const KEY_ZOOM_ENABLED = true;


// Auto-movimiento (cuando está en Idle, se pasea solo cada cierto tiempo)
const AUTO_ROAM_ENABLED = true;
const AUTO_ROAM_MIN_SEC = 10;
const AUTO_ROAM_MAX_SEC = 22;

// =====================
// Scene
// =====================
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1020);

const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.03, 800);
camera.position.set(6, 4, 10);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

// Lights
scene.add(new THREE.HemisphereLight(0xffffff, 0x202030, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(6, 12, 8);
scene.add(sun);

// Controls
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.zoomSpeed = WHEEL_ZOOM_SPEED;
controls.minDistance = 0.25;
controls.maxDistance = 200;
controls.maxPolarAngle = Math.PI / 2.02;

// =====================
// UI
// =====================
const ui = document.createElement("div");
ui.style.cssText = `
position:fixed; left:14px; top:14px; z-index:10;
background:rgba(0,0,0,.55); color:#fff;
padding:12px 14px; border-radius:14px;
font: 14px/1.25 system-ui,Segoe UI,Arial;
backdrop-filter: blur(8px);
max-width: 460px;
`;
ui.innerHTML = `
<div style="font-weight:700; font-size:16px;">Asistente Base</div>
<div id="envLine" style="margin-top:6px; opacity:.82;">Entorno: cargando...</div>
<div id="status" style="margin-top:6px; opacity:.9;">Cargando...</div>
<div id="route" style="margin-top:6px; opacity:.75;"></div>
<div style="margin-top:10px; display:flex; gap:8px; flex-wrap:wrap;">
  <button id="btnIdle">Idle</button>
  <button id="btnRand">Caminar random</button>
  <button id="btnFloat">Flotar ON/OFF</button>
  <button id="btnReset">Reset cámara</button>
  <button id="btnLoadVtuber">Cargar VTuber (VRM/GLB)</button>
  <button id="btnMode">Cambiar entorno</button>
</div>
<div style="margin-top:10px; display:flex; align-items:center; gap:10px; flex-wrap:wrap; opacity:.9;">
  <div style="min-width:110px;">Tamaño VTuber</div>
  <input id="vtSize" type="range" min="0.05" max="2.00" step="0.01" value="0.60" />
  <span id="vtSizeVal" style="opacity:.85;">1.00x</span>
</div>
<div style="margin-top:10px; opacity:.85;">Click/toque en el piso: mover a ese punto</div>
<div style="margin-top:6px; opacity:.72;">Fase 1: avatar y room ahora están desacoplados</div>
<div style="margin-top:6px; opacity:.75;">Zoom: rueda / Flechas ↑ ↓ (Shift = turbo)</div>
<div style="margin-top:8px; opacity:.7;">Ruta: A* en grilla (camino corto) + “aprende” cuando choca</div>
`;
document.body.appendChild(ui);

for (const b of ui.querySelectorAll("button")) {
  b.style.cssText = `border:0;padding:8px 12px;border-radius:10px;background:#fff;color:#111;cursor:pointer;font-weight:600;`;
}
const envLineEl = ui.querySelector("#envLine");
const statusEl = ui.querySelector("#status");
const routeEl = ui.querySelector("#route");
envLineEl.textContent = APP_MODE === "room" ? "Entorno: room opcional" : "Entorno: avatar independiente";

const fpsEl = document.createElement("div");
fpsEl.style.cssText = `
position:fixed; right:12px; bottom:10px; z-index:10;
background:rgba(0,0,0,.55); color:#fff;
padding:6px 10px; border-radius:12px;
font: 12px system-ui,Segoe UI,Arial;
backdrop-filter: blur(8px);
`;
document.body.appendChild(fpsEl);
let fpsSmooth = 60;

// =====================
// Avatar (placeholder)
// =====================
const avatar = new THREE.Group();
const body = new THREE.Mesh(
  new THREE.CylinderGeometry(AVATAR_BASE_RADIUS, AVATAR_BASE_RADIUS, AVATAR_BASE_HEIGHT, 16),
  new THREE.MeshStandardMaterial({ color: 0x60a5fa, roughness: 0.45, emissive: 0x1d4ed8, emissiveIntensity: 0.22 })
);
body.position.y = AVATAR_BASE_HEIGHT * 0.5;

const head = new THREE.Mesh(
  new THREE.SphereGeometry(0.25, 18, 18),
  new THREE.MeshStandardMaterial({ color: 0xe0f2fe, roughness: 0.35, emissive: 0x1e3a8a, emissiveIntensity: 0.10 })
);
head.position.y = AVATAR_BASE_HEIGHT + 0.15;

avatar.add(body, head);
scene.add(avatar);

// =====================
// VTuber loader (VRM/GLB)
// =====================
let vtuberRoot = null;
let vtSizeMul = 1.0;

// Animación procedural (walk/idle) en módulo aparte
const vtAnim = createVtuberAnimator();

function clearAvatar() {
  // quita placeholder o modelo previo
  while (avatar.children.length) avatar.remove(avatar.children[0]);
}

// Medidas base del VTuber para evitar el bug de “se vuelve diminuto” al mover el slider.
// (Guardamos la altura/minY del modelo a escala 1, y luego calculamos una escala ABSOLUTA.)
let vtBaseHeight = null;
let vtBaseMinY = null;

function computeVtuberBase(obj) {
  const saveAvatarScale = avatar.scale.clone();
  const savePos = obj.position.clone();
  const saveRot = obj.rotation.clone();
  const saveScale = obj.scale.clone();

  // Estado neutro de medición
  avatar.scale.set(1, 1, 1);
  obj.position.set(0, 0, 0);
  obj.rotation.set(0, 0, 0);
  obj.scale.set(1, 1, 1);

  obj.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(obj);
  vtBaseHeight = Math.max(1e-6, b.max.y - b.min.y);
  vtBaseMinY = b.min.y;

  // restore
  obj.position.copy(savePos);
  obj.rotation.copy(saveRot);
  obj.scale.copy(saveScale);
  avatar.scale.copy(saveAvatarScale);
}

function autoscaleVtuber(obj) {
  if (!state.worldSize || !state.worldSize.y) return;
  if (!vtBaseHeight || !Number.isFinite(vtBaseHeight)) computeVtuberBase(obj);

  // objetivo en unidades del mundo: (altura deseada en metros) relativo a altura asumida del cuarto
  const desiredUnits = state.worldSize.y * (VTUBER_HEIGHT_M / WORLD_ASSUMED_HEIGHT_M) * vtSizeMul;

  // Compensar scale del grupo avatar (el VTuber cuelga dentro de avatar)
  const parentScaleY = Math.max(1e-6, avatar.scale.y);

  // Escala ABSOLUTA (no multiplicativa) => slider estable, sin colapsos
  const k = desiredUnits / (vtBaseHeight * parentScaleY);
  obj.scale.setScalar(k);

  // Pies a y=0 usando baseMinY (estable)
  obj.position.y = -vtBaseMinY * k;
}

function attachVtuber(modelScene) {
  clearAvatar();
  vtuberRoot = modelScene;
  // limpiamos transforms por si vienen raros
  vtuberRoot.position.set(0, 0, 0);
  vtuberRoot.rotation.set(0, 0, 0);
  vtuberRoot.scale.set(1, 1, 1);

  autoscaleVtuber(vtuberRoot);
  avatar.add(vtuberRoot);
  try { vtAnim.bind(vtuberRoot); } catch (e) { console.warn("[VTANIM] bind falló", e); }
  if (APP_MODE !== "room") focusAvatarView();
}

function loadVtuberFromURL(url) {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        attachVtuber(gltf.scene || gltf.scenes?.[0]);
        resolve(true);
      },
      undefined,
      (err) => reject(err)
    );
  });
}

function loadVtuberFromFile(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(fr.error);
    fr.onload = () => {
      try {
        const ab = fr.result;
        loader.parse(
          ab,
          "",
          (gltf) => {
            attachVtuber(gltf.scene || gltf.scenes?.[0]);
            resolve(true);
          },
          (err) => reject(err)
        );
      } catch (e) {
        reject(e);
      }
    };
    fr.readAsArrayBuffer(file);
  });
}

// file picker oculto
const vtInput = document.createElement("input");
vtInput.type = "file";
vtInput.accept = ".vrm,.glb,.gltf";
vtInput.style.display = "none";
document.body.appendChild(vtInput);

vtInput.addEventListener("change", async () => {
  const f = vtInput.files && vtInput.files[0];
  if (!f) return;
  statusEl.textContent = "Cargando VTuber...";
  try {
    await loadVtuberFromFile(f);
    statusEl.textContent = APP_MODE === "room" ? "Listo ✅ (modo room)" : "Listo ✅ (modo avatar)";
  } catch (e) {
    console.error("[VTUBER] no se pudo cargar:", e);
    statusEl.textContent = "No se pudo cargar VTuber 😵 (mira consola F12)";
  } finally {
    vtInput.value = "";
  }
});

// Debug: línea de ruta
let pathLine = null;
function setPathLine(points) {
  if (pathLine) {
    pathLine.geometry.dispose();
    pathLine.material.dispose();
    scene.remove(pathLine);
    pathLine = null;
  }
  if (!points || points.length < 2) return;
  const geom = new THREE.BufferGeometry().setFromPoints(points.map(p => new THREE.Vector3(p.x, 0.02, p.z)));
  const mat = new THREE.LineBasicMaterial({ color: 0x6ee7ff, transparent: true, opacity: 0.9 });
  pathLine = new THREE.Line(geom, mat);
  scene.add(pathLine);
}

// =====================
// Helpers
// =====================
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}
function lerpAngle(a, b, t) {
  const d = wrapAngle(b - a);
  return a + d * t;
}
function median(arr) {
  if (!arr.length) return NaN;
  const a = arr.slice().sort((x, y) => x - y);
  return a[Math.floor(a.length * 0.5)];
}

// =====================
// Navigation grid
// =====================
const nav = {
  ready: false,
  w: 0,
  h: 0,
  cell: 0.3,
  ox: 0,
  oz: 0,
  walk: null, // Uint8Array (1=walkable)
};

function idx(x, z) { return z * nav.w + x; }
function inBounds(x, z) { return x >= 0 && z >= 0 && x < nav.w && z < nav.h; }
function isWalkable(x, z) { return inBounds(x, z) && nav.walk[idx(x, z)] === 1; }

function worldToCell(x, z) {
  const cx = Math.floor((x - nav.ox) / nav.cell);
  const cz = Math.floor((z - nav.oz) / nav.cell);
  return { cx, cz };
}

function cellToWorld(cx, cz, out = new THREE.Vector3()) {
  out.x = nav.ox + (cx + 0.5) * nav.cell;
  out.y = 0;
  out.z = nav.oz + (cz + 0.5) * nav.cell;
  return out;
}

function nearestWalkableCell(cx, cz, maxR = 25) {
  if (isWalkable(cx, cz)) return { cx, cz };
  for (let r = 1; r <= maxR; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue; // perímetro
        const x = cx + dx, z = cz + dz;
        if (isWalkable(x, z)) return { cx: x, cz: z };
      }
    }
  }
  return null;
}

class MinHeap {
  constructor() { this.a = []; }
  push(node, pri) {
    const a = this.a;
    a.push({ node, pri });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].pri <= a[i].pri) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    if (!a.length) return null;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].pri < a[m].pri) m = l;
        if (r < a.length && a[r].pri < a[m].pri) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top.node;
  }
  get size() { return this.a.length; }
}

function astar(start, goal) {
  if (!nav.ready) return null;
  if (!isWalkable(start.cx, start.cz) || !isWalkable(goal.cx, goal.cz)) return null;

  const W = nav.w, H = nav.h;
  const N = W * H;

  const g = new Float32Array(N);
  const f = new Float32Array(N);
  const came = new Int32Array(N);
  const openFlag = new Uint8Array(N);
  const closed = new Uint8Array(N);

  for (let i = 0; i < N; i++) { g[i] = 1e20; f[i] = 1e20; came[i] = -1; }

  const s = idx(start.cx, start.cz);
  const t = idx(goal.cx, goal.cz);

  function h(cx, cz) {
    // diag heuristic
    const dx = Math.abs(cx - goal.cx);
    const dz = Math.abs(cz - goal.cz);
    const dmin = Math.min(dx, dz);
    const dmax = Math.max(dx, dz);
    return dmin * 1.41421356 + (dmax - dmin);
  }

  g[s] = 0;
  f[s] = h(start.cx, start.cz);

  const heap = new MinHeap();
  heap.push(s, f[s]);
  openFlag[s] = 1;

  const dirs = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, 1.41421356], [1, -1, 1.41421356], [-1, 1, 1.41421356], [-1, -1, 1.41421356]
  ];

  while (heap.size) {
    const cur = heap.pop();
    if (cur === null) break;
    if (closed[cur]) continue;

    if (cur === t) {
      // reconstruct
      const out = [];
      let p = cur;
      while (p !== -1) {
        const cx = p % W;
        const cz = (p / W) | 0;
        out.push({ cx, cz });
        p = came[p];
      }
      out.reverse();
      return out;
    }

    closed[cur] = 1;

    const cx = cur % W;
    const cz = (cur / W) | 0;

    for (const [dx, dz, cost] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (!isWalkable(nx, nz)) continue;

      // evitar cortar esquinas
      if (dx !== 0 && dz !== 0) {
        if (!isWalkable(cx + dx, cz) || !isWalkable(cx, cz + dz)) continue;
      }

      const ni = idx(nx, nz);
      if (closed[ni]) continue;

      const ng = g[cur] + cost;
      if (ng < g[ni]) {
        came[ni] = cur;
        g[ni] = ng;
        f[ni] = ng + h(nx, nz);
        heap.push(ni, f[ni]);
        openFlag[ni] = 1;
      }
    }
  }
  return null;
}

// =====================
// Room loading + floor align
// =====================
const state = {
  room: null,
  environmentRoot: null,
  meshes: [],
  obstacles: [],
  worldBox: null,
  worldSize: new THREE.Vector3(),
  worldCenter: new THREE.Vector3(),
};

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

function collectMeshes(root) {
  const meshes = [];
  root.traverse(o => {
    if (o.isMesh) {
      o.frustumCulled = true;
      meshes.push(o);
    }
  });
  return meshes;
}

function lowestUpHitY(intersects) {
  let best = Infinity;
  for (const hit of intersects) {
    const n = hit.face?.normal;
    if (!n) continue;
    // normal está en espacio local del mesh; transformarla a world
    const wn = n.clone().transformDirection(hit.object.matrixWorld);
    const dot = wn.dot(new THREE.Vector3(0, 1, 0));
    if (dot < MAX_SLOPE_DOT) continue;
    best = Math.min(best, hit.point.y);
  }
  return Number.isFinite(best) ? best : NaN;
}

function estimateFloorBySampling(meshes, box, samples = 90) {
  const ys = [];
  const topY = box.max.y + 2.0;

  for (let i = 0; i < samples; i++) {
    const x = THREE.MathUtils.lerp(box.min.x, box.max.x, Math.random());
    const z = THREE.MathUtils.lerp(box.min.z, box.max.z, Math.random());

    raycaster.set(new THREE.Vector3(x, topY, z), new THREE.Vector3(0, -1, 0));
    raycaster.far = (topY - box.min.y) + 10;

    const hits = raycaster.intersectObjects(meshes, true);
    const y = lowestUpHitY(hits);
    if (Number.isFinite(y)) ys.push(y);
  }

  if (!ys.length) return box.min.y;

  let yMed = median(ys);
  const sizeY = box.max.y - box.min.y;

  // si el “median” está demasiado alto, usa percentil 20%
  if (yMed > box.min.y + sizeY * 0.60) {
    ys.sort((a, b) => a - b);
    yMed = ys[Math.floor(ys.length * 0.20)];
  }

  return yMed;
}

function buildObstacles(meshes, roomBox) {
  const obs = [];
  const tmp = new THREE.Box3();
  const roomSize = roomBox ? roomBox.getSize(new THREE.Vector3()) : null;

  for (const m of meshes) {
    tmp.setFromObject(m);

    const sx = tmp.max.x - tmp.min.x;
    const sz = tmp.max.z - tmp.min.z;
    const sy = tmp.max.y - tmp.min.y;

    // Ignorar cosas casi a nivel de piso (piso/base)
    if (tmp.max.y <= 0.06) continue;

    // Ignorar cosas completamente por encima de la cabeza del agente
    if (tmp.min.y >= AGENT_HEIGHT) continue;

    // Ignorar ruido muy pequeño
    if (sx * sz < 0.01 && sy < 0.25) continue;

    // Ignorar la "malla estructural" gigante (piso+paredes+techo) para que no bloquee TODA la grilla
    if (roomSize) {
      const hugeFoot = sx > roomSize.x * 0.80 && sz > roomSize.z * 0.80;
      const tall = sy > roomSize.y * 0.55;
      const touchesFloor = tmp.min.y <= 0.20;
      if (hugeFoot && tall && touchesFloor) continue;
    }

    obs.push(tmp.clone());
  }
  return obs;
}

function buildNavGrid(meshes, obstacles, box) {
  const sizeX = box.max.x - box.min.x;
  const sizeZ = box.max.z - box.min.z;
  const maxSize = Math.max(sizeX, sizeZ);

  nav.cell = clamp(maxSize / GRID_TARGET_CELLS, 0.18, 0.55);
  nav.w = Math.ceil(sizeX / nav.cell);
  nav.h = Math.ceil(sizeZ / nav.cell);

  // cap razonable
  nav.w = clamp(nav.w, 20, 140);
  nav.h = clamp(nav.h, 20, 140);

  nav.ox = box.min.x;
  nav.oz = box.min.z;

  nav.walk = new Uint8Array(nav.w * nav.h);

  // 1) marcar walkable por raycast al piso (y≈0)
  const topY = box.max.y + 2.0;
  const up = new THREE.Vector3(0, 1, 0);

  // Optimización: mallas que tocan el piso (sin filtrar por maxY, porque el cuarto puede ser una malla alta)
  const nearFloorMeshes = [];
  const tmpB = new THREE.Box3();
  for (const m of meshes) {
    tmpB.setFromObject(m);
    if (tmpB.min.y <= 0.35) nearFloorMeshes.push(m);
  }
  const rayMeshes = nearFloorMeshes.length ? nearFloorMeshes : meshes;

  for (let z = 0; z < nav.h; z++) {
    for (let x = 0; x < nav.w; x++) {
      const wx = nav.ox + (x + 0.5) * nav.cell;
      const wz = nav.oz + (z + 0.5) * nav.cell;

      raycaster.set(new THREE.Vector3(wx, topY, wz), new THREE.Vector3(0, -1, 0));
      raycaster.far = (topY - box.min.y) + 10;

      const hits = raycaster.intersectObjects(rayMeshes, true);
      const y = lowestUpHitY(hits);

      if (Number.isFinite(y) && Math.abs(y - 0) <= FLOOR_TOL) {
        nav.walk[idx(x, z)] = 1;
      }
    }
  }

  // 2) bloquear por obstáculos (inflados por el radio del agente)
  const inflate = AGENT_RADIUS;
  for (const b of obstacles) {
    const minX = b.min.x - inflate;
    const maxX = b.max.x + inflate;
    const minZ = b.min.z - inflate;
    const maxZ = b.max.z + inflate;

    const x0 = Math.floor((minX - nav.ox) / nav.cell);
    const x1 = Math.floor((maxX - nav.ox) / nav.cell);
    const z0 = Math.floor((minZ - nav.oz) / nav.cell);
    const z1 = Math.floor((maxZ - nav.oz) / nav.cell);

    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (inBounds(x, z)) nav.walk[idx(x, z)] = 0;
      }
    }
  }

  // Conteo
  let walkCount = 0;
  for (let i = 0; i < nav.walk.length; i++) if (nav.walk[i] === 1) walkCount++;

  // Fallback: si no se detectó piso walkable (p.ej. el cuarto viene como malla alta),
  // habilitamos walkable en toda el área y dejamos que los obstáculos lo recorten.
  if (walkCount === 0) {
    nav.walk.fill(1);

    // Bloquear 1 celda de borde para evitar salir del cuarto/bbox
    for (let x = 0; x < nav.w; x++) {
      nav.walk[idx(x, 0)] = 0;
      nav.walk[idx(x, nav.h - 1)] = 0;
    }
    for (let z = 0; z < nav.h; z++) {
      nav.walk[idx(0, z)] = 0;
      nav.walk[idx(nav.w - 1, z)] = 0;
    }

    // Re-aplicar bloqueo por obstáculos (inflados)
    const inflate2 = AGENT_RADIUS;
    for (const b of obstacles) {
      const minX = b.min.x - inflate2;
      const maxX = b.max.x + inflate2;
      const minZ = b.min.z - inflate2;
      const maxZ = b.max.z + inflate2;

      const x0 = Math.floor((minX - nav.ox) / nav.cell);
      const x1 = Math.floor((maxX - nav.ox) / nav.cell);
      const z0 = Math.floor((minZ - nav.oz) / nav.cell);
      const z1 = Math.floor((maxZ - nav.oz) / nav.cell);

      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (inBounds(x, z)) nav.walk[idx(x, z)] = 0;
        }
      }
    }

    walkCount = 0;
    for (let i = 0; i < nav.walk.length; i++) if (nav.walk[i] === 1) walkCount++;
  }

  nav.ready = walkCount > 0;

  routeEl.textContent = nav.ready
    ? `Grilla: ${nav.w}x${nav.h} | cell:${nav.cell.toFixed(2)} | walk:${walkCount}`
    : `Grilla: (falló) — no se detectó piso walkable`;
}

function resetView() {
  if (!state.worldBox) return;
  const c = state.worldCenter;
  const s = state.worldSize;

  controls.target.set(c.x, c.y + s.y * 0.10, c.z);

  const dist = Math.max(s.x, s.y, s.z);
  camera.position.set(c.x + dist * 0.9, c.y + dist * 0.55, c.z + dist * 1.1);

  camera.near = 0.03;
  camera.far = Math.max(400, dist * 20);
  camera.updateProjectionMatrix();

  controls.maxDistance = Math.max(120, dist * 10);
  controls.update();
}

function focusAvatarView() {
  const p = avatar.position.clone();
  const approxHeight = vtuberRoot
    ? clamp(state.worldSize.y * (VTUBER_HEIGHT_M / WORLD_ASSUMED_HEIGHT_M) * vtSizeMul, 1.15, 2.10)
    : Math.max(1.05, AVATAR_BASE_HEIGHT * Math.max(1, avatar.scale.y));

  controls.target.set(p.x, p.y + approxHeight * 0.58, p.z);

  if (APP_MODE !== "room") {
    camera.position.set(
      p.x + 1.35,
      p.y + Math.max(1.55, approxHeight * 1.02),
      p.z + 2.85
    );
    camera.near = 0.03;
    camera.far = 180;
    camera.updateProjectionMatrix();
    controls.minDistance = 1.2;
    controls.maxDistance = 14;
    controls.update();
    return;
  }

  const dist = clamp(approxHeight * 2.9, 2.8, 5.2);
  camera.position.set(
    p.x + dist * 0.70,
    p.y + approxHeight * 0.95,
    p.z + dist * 1.12
  );

  camera.near = 0.03;
  camera.far = Math.max(220, dist * 30);
  camera.updateProjectionMatrix();

  controls.maxDistance = Math.max(22, dist * 9);
  controls.update();
}

const loader = new GLTFLoader();

function finalizeEnvironment(box, meshes = [], obstacles = [], options = {}) {
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  state.meshes = meshes;
  state.obstacles = obstacles;
  state.worldBox = box.clone();
  state.worldSize.copy(size);
  state.worldCenter.copy(center);

  const avatarScale = options.avatarScale ?? clamp(state.worldSize.x / 10.0, 0.70, 1.35);
  avatar.scale.setScalar(avatarScale);
  AVATAR_OFFSET_Y = 0.06 * avatarScale;

  buildNavGrid(meshes, obstacles, box);

  if (nav.ready) {
    const ccell = worldToCell(0, 0);
    const near = nearestWalkableCell(ccell.cx, ccell.cz, 35) || nearestWalkableCell(Math.floor(nav.w / 2), Math.floor(nav.h / 2), 35);
    if (near) {
      const p = cellToWorld(near.cx, near.cz);
      avatar.position.set(p.x, AVATAR_OFFSET_Y, p.z);
    } else {
      avatar.position.set(0, AVATAR_OFFSET_Y, 0);
    }
  } else {
    avatar.position.set(0, AVATAR_OFFSET_Y, 0);
  }

  if (options.focusOnAvatar) focusAvatarView();
  else resetView();
  if (vtuberRoot) autoscaleVtuber(vtuberRoot);
  statusEl.textContent = options.statusText || (APP_MODE === "room" ? "Listo ✅ (modo room)" : "Listo ✅ (modo avatar)");
  scheduleAutoRoam();
}

function createAssistantEnvironment() {
  const root = new THREE.Group();
  root.name = "assistant_environment";

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(2.65, 72),
    new THREE.MeshStandardMaterial({ color: 0x243447, roughness: 0.94, metalness: 0.02 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(2.15, 2.45, 64),
    new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.26, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.01;
  root.add(ring);

  const pad = new THREE.Mesh(
    new THREE.CylinderGeometry(0.78, 0.92, 0.18, 48),
    new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.72, metalness: 0.08, emissive: 0x0f172a, emissiveIntensity: 0.35 })
  );
  pad.position.y = 0.09;
  pad.receiveShadow = true;
  root.add(pad);

  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(6.0, 3.6),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 1.0, metalness: 0.0 })
  );
  wall.position.set(0, 1.7, -2.2);
  root.add(wall);

  const grid = new THREE.GridHelper(5.4, 18, 0x93c5fd, 0x334155);
  grid.position.y = 0.002;
  root.add(grid);

  const key = new THREE.SpotLight(0xffffff, 2.2, 16, Math.PI / 5, 0.30, 1.0);
  key.position.set(1.8, 4.8, 2.8);
  key.target.position.set(0, 0.85, 0);
  root.add(key);
  root.add(key.target);

  const fill = new THREE.PointLight(0x93c5fd, 0.8, 10, 2.0);
  fill.position.set(-1.5, 2.2, 1.8);
  root.add(fill);

  const rimLight = new THREE.PointLight(0xffffff, 0.55, 10, 2.0);
  rimLight.position.set(0, 2.4, -1.7);
  root.add(rimLight);

  scene.add(root);
  state.environmentRoot = root;
  state.room = null;

  const box = new THREE.Box3(
    new THREE.Vector3(-2.7, 0, -2.25),
    new THREE.Vector3(2.7, ASSISTANT_WORLD.height, 2.7)
  );

  finalizeEnvironment(box, [floor, pad], [], {
    avatarScale: 1.0,
    statusText: "Listo ✅ (avatar independiente)",
    focusOnAvatar: true,
  });
}

function createRoomEnvironment() {
  loader.load(
    ROOM_URL,
    (gltf) => {
      const room = gltf.scene;

      const box0 = new THREE.Box3().setFromObject(room);
      const center0 = box0.getCenter(new THREE.Vector3());
      room.position.x += -center0.x;
      room.position.z += -center0.z;

      scene.add(room);
      room.updateMatrixWorld(true);

      const meshes = collectMeshes(room);
      const box1 = new THREE.Box3().setFromObject(room);

      const floorY = estimateFloorBySampling(meshes, box1, 120);
      room.position.y += -floorY;
      room.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(room);
      const obstacles = buildObstacles(meshes, box);

      state.room = room;
      state.environmentRoot = room;

      finalizeEnvironment(box, meshes, obstacles, {
        avatarScale: clamp(box.getSize(new THREE.Vector3()).x / 10.0, 0.70, 1.35),
        statusText: "Listo ✅ (modo room)",
      });

      console.log("[GLB] floorY estimado (antes de alinear):", floorY);
      console.log("[GLB] box minY/maxY:", box.min.y, box.max.y, "size:", box.getSize(new THREE.Vector3()));
      console.log("[NAV] grid:", nav.w, nav.h, "cell:", nav.cell);
    },
    undefined,
    (err) => {
      statusEl.textContent = "Error cargando GLB (mira consola)";
      console.error(err);
    }
  );
}

function initEnvironment() {
  if (APP_MODE === "room") createRoomEnvironment();
  else createAssistantEnvironment();

  if (!vtuberRoot) {
    loadVtuberFromURL(VTUBER_AUTO_URL)
      .then(() => {
        if (APP_MODE !== "room") setTimeout(() => focusAvatarView(), 30);
        if (state.worldBox) statusEl.textContent = APP_MODE === "room" ? "Listo ✅ (modo room)" : "Listo ✅ (avatar independiente)";
      })
      .catch((err) => {
        console.warn("[VTUBER] autoload falló:", err);
        statusEl.textContent = APP_MODE === "room"
          ? "Listo ✅ (modo room, VTuber no cargó)"
          : "Listo ✅ (modo avatar, VTuber no cargó)";
      });
  }
}

initEnvironment();

// =====================
// Modes + planning
// =====================
let mode = "idle";      // idle | random | move
let floatOn = false;

let t = 0; // reloj global (segundos)
let autoRoaming = false;
let autoRoamNextT = 0;

function scheduleAutoRoam() {
  if (!AUTO_ROAM_ENABLED) return;
  const span = AUTO_ROAM_MIN_SEC + Math.random() * (AUTO_ROAM_MAX_SEC - AUTO_ROAM_MIN_SEC);
  autoRoamNextT = t + span;
}

let goalCell = null;
let pathCells = null;
let pathPoints = null;
let pathI = 0;

function clearPath() {
  goalCell = null;
  pathCells = null;
  pathPoints = null;
  pathI = 0;
  setPathLine(null);
}

function planToCell(goalCx, goalCz) {
  if (!nav.ready) return false;
  // Clamp a la grilla para evitar “objetivo fuera” cuando el click cae cerca del borde
  goalCx = clamp(goalCx, 0, nav.w - 1);
  goalCz = clamp(goalCz, 0, nav.h - 1);

  const s0 = worldToCell(avatar.position.x, avatar.position.z);
  s0.cx = clamp(s0.cx, 0, nav.w - 1);
  s0.cz = clamp(s0.cz, 0, nav.h - 1);

  // start: si el avatar cae en celda no-walkable (o incluso fuera), lo "snap" a la walkable más cercana
  const start = nearestWalkableCell(s0.cx, s0.cz, 40);
  if (!start) {
    statusEl.textContent = "No hay ruta 😵 (inicio fuera del piso walkable)";
    clearPath();
    return false;
  }

  // goal: si nos pasan una celda walkable úsala; si no, busca la walkable más cercana
  const goal = isWalkable(goalCx, goalCz) ? { cx: goalCx, cz: goalCz } : nearestWalkableCell(goalCx, goalCz, 40);
  if (!goal) {
    statusEl.textContent = "No hay ruta 😵 (objetivo fuera del piso walkable)";
    clearPath();
    return false;
  }

  const cells = astar(start, goal);
  if (!cells || cells.length < 2) {
    statusEl.textContent = "No hay ruta 😵";
    clearPath();
    return false;
  }

  goalCell = goal;
  pathCells = cells;
  pathPoints = cells.map(c => cellToWorld(c.cx, c.cz, new THREE.Vector3()));
  pathI = 1;
  setPathLine(pathPoints);
  return true;
}

function planToWorld(wx, wz) {
  if (!nav.ready) return false;
  const g0 = worldToCell(wx, wz);
  return planToCell(g0.cx, g0.cz);
}

function randomWalkableGoal(minDist = 1.8) {
  if (!nav.ready) return null;

  const s = worldToCell(avatar.position.x, avatar.position.z);
  const sW = cellToWorld(s.cx, s.cz, new THREE.Vector3());

  for (let k = 0; k < 40; k++) {
    const cx = (Math.random() * nav.w) | 0;
    const cz = (Math.random() * nav.h) | 0;
    if (!isWalkable(cx, cz)) continue;
    const p = cellToWorld(cx, cz, new THREE.Vector3());
    if (p.distanceTo(sW) < minDist) continue;
    return { cx, cz, p };
  }
  return null;
}

// =====================
// Input
// =====================
ui.querySelector("#btnIdle").onclick = () => {
  mode = "idle";
  clearPath();
  statusEl.textContent = APP_MODE === "room" ? "Listo ✅ (modo room)" : "Listo ✅ (modo avatar)";
  scheduleAutoRoam();
};

ui.querySelector("#btnRand").onclick = () => {
  if (mode !== "random") {
    mode = "random";
    autoRoaming = false;
    statusEl.textContent = "Caminando random...";

    const g = randomWalkableGoal();
    if (g) planToCell(g.cx, g.cz);
  } else {
    mode = "idle";
    clearPath();
    statusEl.textContent = APP_MODE === "room" ? "Listo ✅ (modo room)" : "Listo ✅ (modo avatar)";
    scheduleAutoRoam();
  }
};

ui.querySelector("#btnFloat").onclick = () => { floatOn = !floatOn; };
ui.querySelector("#btnReset").onclick = () => resetView();

ui.querySelector("#btnLoadVtuber").onclick = () => {
  // abrir selector
  vtInput.click();
};

ui.querySelector("#btnMode").onclick = () => {
  const nextMode = APP_MODE === "room" ? "assistant" : "room";
  const u = new URL(window.location.href);
  if (nextMode === "assistant") u.searchParams.delete("mode");
  else u.searchParams.set("mode", "room");
  window.location.href = u.toString();
};
ui.querySelector("#btnMode").textContent = APP_MODE === "room" ? "Ir a avatar" : "Ir a room";

const vtSize = ui.querySelector("#vtSize");
const vtSizeVal = ui.querySelector("#vtSizeVal");
// Inicializar multiplicador desde el valor del slider
vtSizeMul = parseFloat(vtSize?.value || "1") || 1.0;
if (vtSize && vtSizeVal) {
  vtSizeVal.textContent = vtSizeMul.toFixed(2) + "x";
  vtSize.addEventListener("input", () => {
    vtSizeMul = parseFloat(vtSize.value || "1") || 1.0;
    vtSizeVal.textContent = vtSizeMul.toFixed(2) + "x";
    if (vtuberRoot) autoscaleVtuber(vtuberRoot);
  });
}

// click/touch: mover a ese punto (sobre el plano y=0)
window.addEventListener("pointerdown", (e) => {
  if (!nav.ready) return;

  ndc.x = (e.clientX / innerWidth) * 2 - 1;
  ndc.y = -(e.clientY / innerHeight) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);

  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(plane, hit)) {
    const ok = planToWorld(hit.x, hit.z);
    if (ok) {
      mode = "move";
      autoRoaming = false;
      statusEl.textContent = "Moviéndose...";
    }
  }
});

// Zoom con flechas
const key = { in: false, out: false, shift: false };

// Definida FUERA del if (scope global) para evitar ReferenceError en módulos ES
function zoomByKeys(dir, turbo = false) {
  // dir: +1 acercar, -1 alejar
  const baseStep = turbo ? 1.20 : 0.45;
  const v = camera.position.clone().sub(controls.target);
  const dist = v.length();

  const minD = controls.minDistance ?? 0.25;
  const maxD = controls.maxDistance ?? 200;

  const newDist = Math.min(maxD, Math.max(minD, dist - dir * baseStep));
  if (dist > 1e-6) v.setLength(newDist);

  camera.position.copy(controls.target.clone().add(v));
  controls.update();
}

if (KEY_ZOOM_ENABLED) {
  addEventListener("keydown", (e) => {
    if (e.key === "Shift") key.shift = true;
    if (e.key === "ArrowUp") { key.in = true; e.preventDefault(); }
    if (e.key === "ArrowDown") { key.out = true; e.preventDefault(); }
  }, { passive: false });

  addEventListener("keyup", (e) => {
    if (e.key === "Shift") key.shift = false;
    if (e.key === "ArrowUp") { key.in = false; e.preventDefault(); }
    if (e.key === "ArrowDown") { key.out = false; e.preventDefault(); }
  }, { passive: false });
}

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
});

// =====================
// “Aprendizaje” por choque (simple)
// =====================
function markCellBlocked(cx, cz) {
  if (!inBounds(cx, cz)) return;
  nav.walk[idx(cx, cz)] = 0;
}

function replanIfPossible() {
  if (!goalCell) return false;
  const goalW = cellToWorld(goalCell.cx, goalCell.cz, new THREE.Vector3());
  return planToWorld(goalW.x, goalW.z);
}

// =====================
// Animate
// =====================
let last = performance.now();
function animate(now) {
  requestAnimationFrame(animate);

  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  t += dt;

  const fps = 1 / Math.max(1e-6, dt);
  fpsSmooth = fpsSmooth * 0.9 + fps * 0.1;
  fpsEl.textContent = `FPS: ${fpsSmooth.toFixed(0)} | DPR:${renderer.getPixelRatio().toFixed(2)} | Tri:${renderer.info.render.triangles} | Calls:${renderer.info.render.calls}`;
  let movingNow = false;

  // ===== seguir ruta =====
  if (pathPoints && pathI < pathPoints.length) {
    const wp = pathPoints[pathI];
    const pos = avatar.position;

    const dx = wp.x - pos.x;
    const dz = wp.z - pos.z;
    const dist = Math.hypot(dx, dz);

    // Girar para mirar hacia donde va (VTuber)
    if (dist > 1e-6) {
      const desiredYaw = Math.atan2(dx, dz) + VTUBER_YAW_OFFSET;
      const k = clamp(TURN_SPEED * dt, 0, 1);
      avatar.rotation.y = lerpAngle(avatar.rotation.y, desiredYaw, k);
    }

    if (dist < WAYPOINT_EPS) {
      pathI++;

      if (pathI >= pathPoints.length) {
        if (mode === "random") {
          // nuevo destino
          const g = randomWalkableGoal();
          if (g) planToCell(g.cx, g.cz);
        } else {
          statusEl.textContent = APP_MODE === "room" ? "Listo ✅ (modo room)" : "Listo ✅ (modo avatar)";
          mode = "idle";
          autoRoaming = false;
          clearPath();
          scheduleAutoRoam();
        }
      }
    } else {
      // Proponer paso
      movingNow = true;
      const step = MOVE_SPEED * dt;
      const nx = pos.x + (dx / dist) * step;
      const nz = pos.z + (dz / dist) * step;

      // Chequear colisión por grilla (si intenta entrar a celda bloqueada)
      const c = worldToCell(nx, nz);

      if (!isWalkable(c.cx, c.cz)) {
        // “aprende”: marca esa celda como bloqueada y replantea
        markCellBlocked(c.cx, c.cz);
        const ok = replanIfPossible();
        statusEl.textContent = ok ? "Recalculando ruta..." : "No hay ruta 😵";
      } else {
        pos.x = nx;
        pos.z = nz;
      }
    }
  }

// ===== auto-roam (se mueve solo de vez en cuando, sin tocar botones) =====
if (AUTO_ROAM_ENABLED && nav.ready && mode === "idle" && !pathPoints && t >= autoRoamNextT) {
  const g = randomWalkableGoal(1.6);
  if (g && planToCell(g.cx, g.cz)) {
    autoRoaming = true;
    mode = "move";
    statusEl.textContent = "Caminando solo...";
  }
  scheduleAutoRoam();
}

  // ===== anim VTuber (idle/walk) + altura (piso es y=0) =====
  const bobY = vtAnim.update(dt, movingNow);
  avatar.position.y = AVATAR_OFFSET_Y + (floatOn ? Math.sin(t * 2.2) * 0.08 : 0) + bobY;

  // zoom teclas
  if (KEY_ZOOM_ENABLED && (key.in || key.out)) {
    const turbo = key.shift;
    if (key.in) zoomByKeys(+1, turbo);
    if (key.out) zoomByKeys(-1, turbo);
  }

  controls.update();
  renderer.render(scene, camera);
}

animate(performance.now());
