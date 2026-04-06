import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const statusEl = document.getElementById("status");
const btnIdle  = document.getElementById("btnIdle");
const btnWalk  = document.getElementById("btnWalk");
const btnFloat = document.getElementById("btnFloat");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0f17);

const camera = new THREE.PerspectiveCamera(55, innerWidth/innerHeight, 0.05, 800);

const renderer = new THREE.WebGLRenderer({ antialias:true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.zoomSpeed = 3.8;        // ✅ rueda más rápida
controls.enablePan = true;

// Luces
scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2a2a, 0.95));
const dir = new THREE.DirectionalLight(0xffffff, 1.15);
dir.position.set(6, 10, 6);
dir.castShadow = true;
scene.add(dir);

// Piso invisible para click (se ajusta a la altura real del piso del GLB)
const navFloor = new THREE.Mesh(
  new THREE.PlaneGeometry(800, 800),
  new THREE.MeshBasicMaterial({ transparent:true, opacity:0 })
);
navFloor.rotation.x = -Math.PI / 2;
navFloor.position.y = 0;
scene.add(navFloor);

// Avatar placeholder
const avatar = new THREE.Group();
const body = new THREE.Mesh(
  new THREE.CylinderGeometry(0.18, 0.18, 0.85, 18),
  new THREE.MeshStandardMaterial({ color: 0x1e6bff, roughness:0.7 })
);
body.position.y = 0.425;
body.castShadow = true;

const head = new THREE.Mesh(
  new THREE.SphereGeometry(0.2, 18, 18),
  new THREE.MeshStandardMaterial({ color: 0xbfd3ff, roughness:0.6 })
);
head.position.y = 0.92;
head.castShadow = true;

avatar.add(body, head);
scene.add(avatar);

// Bounds del cuarto
const roomBounds = {
  minX: -2, maxX: 2,
  minZ: -2, maxZ: 2,
  floorY: 0
};

function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }

// ✅ Estimar “piso real” del cuarto (mesh más grande y plano, cerca de abajo)
function estimateFloorY(root){
  const overall = new THREE.Box3().setFromObject(root);
  const overallMinY = overall.min.y;

  let bestScore = -1;
  let bestY = overallMinY;

  const b = new THREE.Box3();
  const s = new THREE.Vector3();

  root.traverse(o => {
    if (!o.isMesh) return;

    b.setFromObject(o);
    b.getSize(s);

    // ignorar cosas pequeñas
    if (s.x < 0.8 || s.z < 0.8) return;

    // preferir superficies planas
    if (s.y > 0.9) return;

    // solo cosas cercanas a la parte baja del modelo
    if (b.min.y > overallMinY + 3.0) return;

    const score = (s.x * s.z) / Math.max(s.y, 0.01);
    if (score > bestScore){
      bestScore = score;
      bestY = b.max.y; // “cara superior” de esa pieza
    }
  });

  return bestY;
}

// Cargar GLB
const ROOM_URL = "/assets/Room_Export.glb";
const loader = new GLTFLoader();

statusEl.textContent = "Cargando cuarto (GLB)…";

loader.load(
  ROOM_URL,
  (gltf) => {
    const room = gltf.scene;

    room.traverse(o => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });

    // Centrar
    let bbox = new THREE.Box3().setFromObject(room);
    const center = bbox.getCenter(new THREE.Vector3());
    room.position.sub(center);

    // Poner “parte más baja” en 0 (base)
    bbox = new THREE.Box3().setFromObject(room);
    room.position.y -= bbox.min.y;

    // ✅ Detectar piso real
    const floorY = estimateFloorY(room);
    roomBounds.floorY = floorY;
    navFloor.position.y = floorY;

    // Bounds XZ
    bbox = new THREE.Box3().setFromObject(room);
    const size = bbox.getSize(new THREE.Vector3());
    const margin = 0.35;
    roomBounds.minX = bbox.min.x + margin;
    roomBounds.maxX = bbox.max.x - margin;
    roomBounds.minZ = bbox.min.z + margin;
    roomBounds.maxZ = bbox.max.z - margin;

    // Avatar justo sobre el piso real
    avatar.position.set(0, floorY, 0);

    // Cámara según tamaño
    const radius = Math.max(size.x, size.z) * 0.9;
    const camY = Math.max(1.6, size.y * 0.55);
    camera.position.set(radius * 0.9, camY, radius * 1.25);
    controls.target.set(0, Math.max(1.0, size.y * 0.35), 0);

    // Límites de zoom (para no meterte dentro)
    controls.minDistance = 0.05;
    controls.maxDistance = radius * 6.0;

    controls.update();
    scene.add(room);

    statusEl.textContent = "Listo ✅ (mouse: rotar/zoom)";
    console.log("[GLB] Listo:", ROOM_URL, "floorY:", floorY, "size:", size);
  },
  (p) => {
    if (p.total) statusEl.textContent = `Cargando… ${Math.round((p.loaded/p.total)*100)}%`;
  },
  (e) => {
    statusEl.textContent = "Error cargando GLB (mira la consola)";
    console.error(e);
  }
);

// Movimiento
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let target = new THREE.Vector3(0, 0, 0);
let walkingRandom = false;
let floating = false;
let nextRandomAt = 0;

function setTargetFromClick(clientX, clientY){
  mouse.x = (clientX / innerWidth) * 2 - 1;
  mouse.y = -(clientY / innerHeight) * 2 + 1;
  raycaster.setFromCamera(mouse, camera);

  const hits = raycaster.intersectObject(navFloor, false);
  if (!hits.length) return;

  const p = hits[0].point;

  const x = clamp(p.x, roomBounds.minX, roomBounds.maxX);
  const z = clamp(p.z, roomBounds.minZ, roomBounds.maxZ);
  const y = floating ? (roomBounds.floorY + 0.65) : roomBounds.floorY;

  target.set(x, y, z);
}

addEventListener("pointerdown", (ev) => {
  const hud = document.getElementById("hud");
  if (hud && hud.contains(ev.target)) return;
  setTargetFromClick(ev.clientX, ev.clientY);
});

btnIdle.onclick = () => {
  walkingRandom = false;
  statusEl.textContent = "Listo ✅ (Idle)";
};

btnWalk.onclick = () => {
  walkingRandom = !walkingRandom;
  statusEl.textContent = walkingRandom ? "Caminando random…" : "Listo ✅";
};

btnFloat.onclick = () => {
  floating = !floating;
  target.y = floating ? (roomBounds.floorY + 0.65) : roomBounds.floorY;
};

// ✅ Zoom con teclas: ↑ acerca / ↓ aleja (haz click en la página primero)
function zoomBy(factor){
  const v = new THREE.Vector3().subVectors(camera.position, controls.target);
  v.multiplyScalar(factor);
  camera.position.copy(controls.target).add(v);
  controls.update();
}
addEventListener("keydown", (e) => {
  if (e.key === "ArrowUp")   zoomBy(0.78);
  if (e.key === "ArrowDown") zoomBy(1.28);
});

function animate(t){
  requestAnimationFrame(animate);

  if (walkingRandom && t > nextRandomAt){
    nextRandomAt = t + 1600 + Math.random()*1400;

    const x = roomBounds.minX + Math.random()*(roomBounds.maxX - roomBounds.minX);
    const z = roomBounds.minZ + Math.random()*(roomBounds.maxZ - roomBounds.minZ);
    const y = floating ? (roomBounds.floorY + 0.65) : roomBounds.floorY;
    target.set(x, y, z);
  }

  const speed = 2.2;
  const a = 1 - Math.exp(-speed * 0.016);
  avatar.position.lerp(target, a);

  controls.update();
  renderer.render(scene, camera);
}
animate(0);

addEventListener("resize", () => {
  camera.aspect = innerWidth/innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});


