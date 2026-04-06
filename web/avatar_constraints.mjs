/**
 * Límites articulares base para control corporal procedural.
 * Versión con controlador simple y flag enabled.
 */
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

export function createAvatarConstraints() {
  const limits = {
    hips:      { x: [-0.65,  0.85], y: [-0.45,  0.45], z: [-0.35,  0.35] },
    spine:     { x: [-0.35,  0.55], y: [-0.30,  0.30], z: [-0.28,  0.28] },
    chest:     { x: [-0.40,  0.60], y: [-0.35,  0.35], z: [-0.35,  0.35] },
    neck:      { x: [-0.35,  0.30], y: [-0.65,  0.65], z: [-0.35,  0.35] },
    head:      { x: [-0.45,  0.35], y: [-0.90,  0.90], z: [-0.45,  0.45] },
    lUpperArm: { x: [-1.80,  1.30], y: [-1.20,  1.20], z: [-1.90,  1.90] },
    rUpperArm: { x: [-1.80,  1.30], y: [-1.20,  1.20], z: [-1.90,  1.90] },
    lLowerArm: { x: [-2.20,  0.20], y: [-0.20,  0.20], z: [-0.40,  0.40] },
    rLowerArm: { x: [-2.20,  0.20], y: [-0.20,  0.20], z: [-0.40,  0.40] },
    lHand:     { x: [-0.90,  0.90], y: [-0.80,  0.80], z: [-0.90,  0.90] },
    rHand:     { x: [-0.90,  0.90], y: [-0.80,  0.80], z: [-0.90,  0.90] },
    lUpperLeg: { x: [-2.10,  1.20], y: [-1.10,  1.10], z: [-1.40,  1.40] },
    rUpperLeg: { x: [-2.10,  1.20], y: [-1.10,  1.10], z: [-1.40,  1.40] },
    lLowerLeg: { x: [-0.20,  2.45], y: [-0.20,  0.20], z: [-0.25,  0.25] },
    rLowerLeg: { x: [-0.20,  2.45], y: [-0.20,  0.20], z: [-0.25,  0.25] },
    lFoot:     { x: [-1.10,  0.90], y: [-0.55,  0.55], z: [-0.55,  0.55] },
    rFoot:     { x: [-1.10,  0.90], y: [-0.55,  0.55], z: [-0.55,  0.55] },
  };

  let enabled = true;

  function clampEuler(euler, key) {
    const lim = limits[key];
    if (!lim || !euler) return euler;
    euler.x = clamp(euler.x, lim.x[0], lim.x[1]);
    euler.y = clamp(euler.y, lim.y[0], lim.y[1]);
    euler.z = clamp(euler.z, lim.z[0], lim.z[1]);
    return euler;
  }

  function setEnabled(v) { enabled = !!v; }

  return {
    limits,
    clampEuler,
    setEnabled,
    get enabled() { return enabled; },
  };
}
