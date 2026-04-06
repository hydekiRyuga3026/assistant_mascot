import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const ROOM_URL = new URL("./assets/Room_Export.glb", import.meta.url).href;

// Hover (separación del piso)
const HOVER_GAP = 0.10;     // qué tanto “flota” sobre el piso
const FLOAT_AMP = 0.18;     // amplitud del bob
const FLOAT_FREQ = 2.2;     // velocidad del bob

const uiStatus = document.getElementById("status");
const fpsEl = document.getElementById("fps");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1020);

const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.02, 2000);
camera.position.set(6, 6, 10);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

// Controles
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.zoomSpeed = 2.7;     // rueda más rápida
controls.minDistance = 0.08;  // acercar máximo
controls.maxDistance = 120;
controls.target.set(0, 1.5, 0);
controls.update();

// Luces livianas
scene.add(new THREE.HemisphereLight(0xffffff, 0x223344, 0.9));

const sun = new THREE.DirectionalLight(0xffffff, 1.0);
sun.position.set(8, 14, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 0.5;
sun.shadow.camera.far = 80;
sun.shadow.camera.left = -25;
sun.shadow.camera.right = 25;
sun.shadow.camera.top = 25;
sun.shadow.camera.bottom = -25;
scene.add(sun);

// Raycast click al piso
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let groundPlane = null;

// Piso real (calculado desde mesh "Floor")
let floorY = 0;

// Avatar provisional (cilindro)
function makeAvatar() {
  const g = new THREE.Group();

  const bodyH = 1.4;
  const bodyR = 0.35;

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(bodyR, bodyR, bodyH, 18),
    new THREE.MeshStandardMaterial({ color: 0x1f57ff, roughness: 0.85, metalness: 0.05 })
  );
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(bodyR * 1.02, 18, 18),
    new THREE.MeshStandardMaterial({ color: 0xa6c2ff, roughness: 0.65, metalness: 0.0, transparent: true, opacity: 0.85 })
  );
  head.position.y = bodyH / 2 + bodyR * 0.72;
  head.castShadow = true;
  g.add(head);

  // distancia del centro del grupo al “suelo” del avatar
  g.userData.halfHeight = bodyH / 2 + 0.02;

  return g;
}

const avatar = makeAvatar();
scene.add(avatar);

let floatMode = false;
let randomWalk = false;

let targetXZ = new THREE.Vector2(0, 0); // solo XZ
let vel = new THREE.Vector3(0, 0, 0);
const moveSpeed = 3.0;

function setStatusOk(text) {
  uiStatus.innerHTML = `${text} <span class="ok">✓</span>`;
}

// Encuentra “Floor” real y toma su TOP Y
function findFloorTopY(roomRoot) {
  let floorMesh = null;

  roomRoot.traverse((o) => {
    if (!floorMesh && o.isMesh && /floor/i.test(o.name)) {
      floorMesh = o;
    }
  });

  if (!floorMesh) return null;

  const floorBox = new THREE.Box3().setFromObject(floorMesh);
  return { meshName: floorMesh.name, topY: floorBox.max.y, box: floorBox };
}

function fitCameraToBox(box) {
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  controls.target.set(center.x, floorY + 1.2, center.z);

  const maxSize = Math.max(size.x, size.y, size.z);
  const dist = maxSize * 1.2 / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  const dir = new THREE.Vector3(1, 0.65, 1).normalize();

  camera.position.copy(controls.target).addScaledVector(dir, dist);
  camera.near = Math.max(0.02, dist / 200);
  camera.far = dist * 20;
  camera.updateProjectionMatrix();
  controls.update();
}

// Plano invisible para clicks (siempre en floorY)
function buildGroundPlane() {
  const pGeo = new THREE.PlaneGeometry(400, 400);
  const pMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0 });
  groundPlane = new THREE.Mesh(pGeo, pMat);
  groundPlane.rotation.x = -Math.PI / 2;
  groundPlane.position.y = floorY;
  groundPlane.name = "__groundPlane";
  scene.add(groundPlane);
}

function avatarBaseY(t) {
  // altura “base” del avatar sobre el piso
  const base = floorY + avatar.userData.halfHeight + HOVER_GAP;
  if (!floatMode) return base;
  return base + Math.sin(t * FLOAT_FREQ) * FLOAT_AMP;
}

// Click para mover (solo XZ)
function onPointer(e) {
  if (!groundPlane) return;

  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -(((e.clientY - rect.top) / rect.height) * 2 - 1)
  );

  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObject(groundPlane, false);
  if (hits.length) {
    targetXZ.set(hits[0].point.x, hits[0].point.z);
  }
}

window.addEventListener("pointerdown", onPointer);

function randomTargetAround() {
  const r = 3.0 + Math.random() * 4.0;
  const a = Math.random() * Math.PI * 2;
  targetXZ.set(Math.cos(a) * r, Math.sin(a) * r);
}

// Botones
document.getElementById("btnIdle").onclick = () => {
  randomWalk = false;
  targetXZ.set(avatar.position.x, avatar.position.z);
};

document.getElementById("btnRandom").onclick = () => {
  randomWalk = !randomWalk;
  uiStatus.textContent = randomWalk ? "Caminando random..." : "Listo";
  if (randomWalk) randomTargetAround();
};

document.getElementById("btnFloat").onclick = () => {
  floatMode = !floatMode;
};

document.getElementById("btnReset").onclick = () => {
  controls.target.copy(avatar.position);
  controls.update();
};

// Zoom con flechas (Shift = turbo)
function zoomBy(factor) {
  const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
  const dist = dir.length();
  const newDist = THREE.MathUtils.clamp(dist * factor, controls.minDistance, controls.maxDistance);
  dir.setLength(newDist);
  camera.position.copy(controls.target).add(dir);
  controls.update();
}

window.addEventListener("keydown", (e) => {
  if (e.key === "ArrowUp") { e.preventDefault(); zoomBy(e.shiftKey ? 0.70 : 0.85); }
  if (e.key === "ArrowDown") { e.preventDefault(); zoomBy(e.shiftKey ? 1.45 : 1.18); }
});

// Resize
window.addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
});

// FPS overlay
let lastT = performance.now();
let acc = 0, frames = 0;

// Cargar GLB
uiStatus.textContent = "Cargando cuarto (GLB)...";
const loader = new GLTFLoader();

loader.load(
  ROOM_URL,
  (gltf) => {
    const room = gltf.scene;

    room.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });

    scene.add(room);

    const wholeBox = new THREE.Box3().setFromObject(room);

    // ✅ Piso real: usar mesh "Floor" si existe
    const floorInfo = findFloorTopY(room);
    if (floorInfo) {
      floorY = floorInfo.topY;
      console.log("[GLB] Floor mesh:", floorInfo.meshName, "topY:", floorInfo.topY);
    } else {
      // fallback: si no hay "Floor", usar box.min.y como último recurso
      floorY = wholeBox.min.y;
      console.warn("[GLB] No encontré mesh 'Floor'. Usando wholeBox.min.y =", floorY);
    }

    // Plano de click en floorY
    buildGroundPlane();

    // Colocar avatar sobre piso
    const center = wholeBox.getCenter(new THREE.Vector3());
    avatar.position.set(center.x, floorY + avatar.userData.halfHeight + HOVER_GAP, center.z);
    targetXZ.set(avatar.position.x, avatar.position.z);

    fitCameraToBox(wholeBox);
    setStatusOk("Listo");
  },
  (xhr) => {
    if (xhr.total) uiStatus.textContent = `Cargando... ${Math.round((xhr.loaded / xhr.total) * 100)}%`;
  },
  (err) => {
    uiStatus.textContent = "ERROR cargando GLB (mira consola)";
    console.error(err);
  }
);

function animate(t) {
  requestAnimationFrame(animate);

  const dt = Math.min(0.033, (t - lastT) / 1000);
  lastT = t;

  if (randomWalk && Math.random() < 0.01) randomTargetAround();

  // mover solo en XZ
  const dx = targetXZ.x - avatar.position.x;
  const dz = targetXZ.y - avatar.position.z;
  const dist = Math.hypot(dx, dz);

  if (dist > 0.02) {
    const dir = new THREE.Vector3(dx / dist, 0, dz / dist);
    vel.lerp(dir.multiplyScalar(moveSpeed), 0.08);
    avatar.position.addScaledVector(vel, dt);
  } else {
    vel.multiplyScalar(0.75);
  }

  // ✅ Y SIEMPRE “encima del piso” (y flotando si floatMode)
  avatar.position.y = avatarBaseY(t / 1000);

  controls.update();
  renderer.render(scene, camera);

  // fps
  acc += dt; frames++;
  if (acc >= 0.25) {
    const info = renderer.info;
    fpsEl.textContent = `FPS: ${Math.round(frames / acc)} | DPR:${renderer.getPixelRatio().toFixed(2)} | Tri:${info.render.triangles} | Calls:${info.render.calls}`;
    acc = 0; frames = 0;
  }
}

requestAnimationFrame(animate);
