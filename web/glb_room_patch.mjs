import * as THREE from "./vendor/three.module.js";
import { GLTFLoader } from "./vendor/jsm/loaders/GLTFLoader.js";

const GLB_URL = "/assets/Room_Export.glb";

function waitForGlobals(){
  return new Promise((resolve) => {
    let tries = 0;
    const t = setInterval(() => {
      // esperamos que tu app principal ya haya creado estas variables globales
      const scene = window.scene;
      const renderer = window.renderer;

      if (scene && renderer) {
        clearInterval(t);
        resolve({scene, renderer});
        return;
      }
      if (++tries > 300) { // 30s
        clearInterval(t);
        console.warn("[GLB] No encontré window.scene/window.renderer. Expónlas en tu app.");
        resolve(null);
      }
    }, 100);
  });
}

const main = async () => {
  const ctx = await waitForGlobals();
  if (!ctx) return;
  const {scene, renderer} = ctx;

  console.log("[GLB] Cargando:", GLB_URL);
  const loader = new GLTFLoader();

  loader.load(GLB_URL, (gltf) => {
    const room = gltf.scene;
    room.name = "ROOM_GLB";
    room.traverse(o => { if(o.isMesh){ o.castShadow=false; o.receiveShadow=false; }});
    scene.add(room);
    console.log("[GLB] Listo ✅");

    // pequeña optimización
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
  }, undefined, (err)=>console.error("[GLB] Error:", err));
};

main();
