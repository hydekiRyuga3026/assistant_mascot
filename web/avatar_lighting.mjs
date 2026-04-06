import * as THREE from "three";

export function applyAvatarLighting(scene, renderer) {
  if (!scene || !renderer) return null;

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.78;

  const rig = new THREE.Group();
  rig.name = "AvatarLightingRig";

  const hemi = new THREE.HemisphereLight(0xe8efff, 0x0d1324, 0.46);
  rig.add(hemi);

  const key = new THREE.DirectionalLight(0xffffff, 0.34);
  key.position.set(-1.8, 2.4, 1.9);
  rig.add(key);

  const fill = new THREE.DirectionalLight(0xc9d8ff, 0.10);
  fill.position.set(1.6, 1.2, 2.6);
  rig.add(fill);

  scene.add(rig);
  return rig;
}

export function prepareAvatarForLighting(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;

      if ("toneMapped" in mat) mat.toneMapped = true;
      if ("fog" in mat) mat.fog = false;

      if ("metalness" in mat && typeof mat.metalness === "number") {
        mat.metalness = Math.min(mat.metalness, 0.04);
      }
      if ("roughness" in mat && typeof mat.roughness === "number") {
        mat.roughness = Math.max(mat.roughness, 0.82);
      }
      if ("envMapIntensity" in mat && typeof mat.envMapIntensity === "number") {
        mat.envMapIntensity = 0.0;
      }
      if ("emissiveIntensity" in mat && typeof mat.emissiveIntensity === "number") {
        mat.emissiveIntensity = Math.min(mat.emissiveIntensity, 0.18);
      }
      if ("needsUpdate" in mat) mat.needsUpdate = true;
    }
  });
}
