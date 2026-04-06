import * as THREE from "https://esm.sh/three@0.160.0";
import { OrbitControls } from "https://esm.sh/three@0.160.0/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "https://esm.sh/three@0.160.0/examples/jsm/loaders/GLTFLoader.js";

const statusEl = document.getElementById("status");

// Renderer
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);

// Scene / Camera
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x20222a);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth/window.innerHeight, 0.05, 5000);
camera.position.set(3, 2, 6);

// Controls
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 1, 0);

// Lights
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.0));
const dir = new THREE.DirectionalLight(0xffffff, 1.15);
dir.position.set(5, 8, 4);
scene.add(dir);

// Load GLB
const loader = new GLTFLoader();
statusEl.textContent = "Cargando: /assets/Room_Export.glb";

loader.load(
  "/assets/Room_Export.glb",
  (gltf) => {
    const room = gltf.scene;
    room.name = "ROOM";
    scene.add(room);

    // Auto encuadre
    const box = new THREE.Box3().setFromObject(room);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    controls.target.copy(center);

    const maxDim = Math.max(size.x, size.y, size.z);
    const dist = maxDim * 1.25;
    const dirVec = new THREE.Vector3(1, 0.55, 1).normalize();

    camera.position.copy(center).addScaledVector(dirVec, dist);
    camera.near = Math.max(0.01, dist / 100);
    camera.far = dist * 50;
    camera.updateProjectionMatrix();

    statusEl.textContent = "Listo ✅ (mouse: rotar/zoom)";
  },
  (xhr) => {
    if (xhr.total) {
      const p = Math.round((xhr.loaded / xhr.total) * 100);
      statusEl.textContent = "Cargando... " + p + "%";
    }
  },
  (err) => {
    console.error(err);
    statusEl.textContent = "Error cargando GLB (mira consola F12)";
  }
);

function onResize(){
  camera.aspect = window.innerWidth/window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener("resize", onResize);

function animate(){
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();
