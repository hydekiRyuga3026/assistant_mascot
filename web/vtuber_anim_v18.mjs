import * as THREE from "three";

/**
 * VTuber procedural animator (mejorado):
 * - Quita la T-pose: brazos a los costados (A-pose/relajado)
 * - Idle: respiración + micro balanceo
 * - Walk: zancada más natural (cadera + torso + piernas + pies) + swing de brazos alrededor de la pose base
 *
 * Nota: Sin IK. Es una animación "good enough" sin depender de Mixamo.
 */
export function createVtuberAnimator() {
  const tmpEuler = new THREE.Euler(0, 0, 0, "XYZ");
  const tmpQuat = new THREE.Quaternion();

  // Ajustes rápidos (si quieres afinar):
  const POSE = {
    // 0..1: cuánto baja los brazos (1 = brazos abajo)
    armsDown: 1.0,
    // radianes aprox
    upperArmDownZ: 1.05,     // ~60°
    upperArmForwardX: -0.20, // un poco hacia adelante
    elbowBendX: -0.35,       // codo ligeramente flexionado
    shoulderRollZ: 0.10,
    handsTurnZ: 0.10,
  };

  const WALK = {
    // amplitudes base
    hipPitch: 0.55,
    kneeBend: 0.85,
    anklePitch: 0.35,
    armSwing: 0.55,
    forearmSwing: 0.18,
    chestYaw: 0.10,
    hipsYaw: 0.10,
    torsoRoll: 0.10,
    bob: 0.020,
  };

  const state = {
    t: 0,
    walk: 0,          // 0..1 (suavizado)
    bound: false,
    bones: {},
    baseQuat: new Map(),
  };

  function collectBones(root) {
    const bones = [];
    root.traverse((o) => {
      if (o && o.isBone) bones.push(o);
    });
    return bones;
  }

  function pick(bones, regexList) {
    for (const r of regexList) {
      const found = bones.find((b) => r.test(b.name));
      if (found) return found;
    }
    return null;
  }

  function saveBase(bone) {
    if (!bone) return;
    if (!state.baseQuat.has(bone.uuid)) state.baseQuat.set(bone.uuid, bone.quaternion.clone());
  }

  function setOffset(bone, rx, ry, rz) {
    if (!bone) return;
    const base = state.baseQuat.get(bone.uuid);
    if (!base) return;
    tmpEuler.set(rx, ry, rz);
    tmpQuat.setFromEuler(tmpEuler);
    bone.quaternion.copy(base).multiply(tmpQuat);
  }

  function bind(root) {
    const bones = collectBones(root);

    const B = {};
    // Tronco
    B.hips  = pick(bones, [/Hips/i, /Pelvis/i, /J_Bip_C_Hips/i]);
    B.spine = pick(bones, [/Spine/i, /J_Bip_C_Spine/i]);
    B.chest = pick(bones, [/Chest/i, /UpperChest/i, /J_Bip_C_Chest/i]);
    B.neck  = pick(bones, [/Neck/i, /J_Bip_C_Neck/i]);
    B.head  = pick(bones, [/Head/i, /J_Bip_C_Head/i]);

    // Hombros / Brazos / Manos
    B.lShoulder = pick(bones, [/LeftShoulder/i, /Shoulder_L/i, /L_Shoulder/i, /J_Bip_L_Shoulder/i]);
    B.rShoulder = pick(bones, [/RightShoulder/i, /Shoulder_R/i, /R_Shoulder/i, /J_Bip_R_Shoulder/i]);

    B.lUpperArm = pick(bones, [/LeftUpperArm/i, /UpperArm_L/i, /L_UpperArm/i, /J_Bip_L_UpperArm/i]);
    B.lLowerArm = pick(bones, [/LeftLowerArm/i, /LowerArm_L/i, /L_LowerArm/i, /J_Bip_L_LowerArm/i]);
    B.rUpperArm = pick(bones, [/RightUpperArm/i, /UpperArm_R/i, /R_UpperArm/i, /J_Bip_R_UpperArm/i]);
    B.rLowerArm = pick(bones, [/RightLowerArm/i, /LowerArm_R/i, /R_LowerArm/i, /J_Bip_R_LowerArm/i]);

    B.lHand = pick(bones, [/LeftHand/i, /Hand_L/i, /L_Hand/i, /J_Bip_L_Hand/i]);
    B.rHand = pick(bones, [/RightHand/i, /Hand_R/i, /R_Hand/i, /J_Bip_R_Hand/i]);

    // Piernas
    B.lUpperLeg = pick(bones, [/LeftUpperLeg/i, /UpperLeg_L/i, /L_UpperLeg/i, /J_Bip_L_UpperLeg/i]);
    B.lLowerLeg = pick(bones, [/LeftLowerLeg/i, /LowerLeg_L/i, /L_LowerLeg/i, /J_Bip_L_LowerLeg/i]);
    B.rUpperLeg = pick(bones, [/RightUpperLeg/i, /UpperLeg_R/i, /R_UpperLeg/i, /J_Bip_R_UpperLeg/i]);
    B.rLowerLeg = pick(bones, [/RightLowerLeg/i, /LowerLeg_R/i, /R_LowerLeg/i, /J_Bip_R_LowerLeg/i]);

    B.lFoot = pick(bones, [/LeftFoot/i, /Foot_L/i, /L_Foot/i, /J_Bip_L_Foot/i]);
    B.rFoot = pick(bones, [/RightFoot/i, /Foot_R/i, /R_Foot/i, /J_Bip_R_Foot/i]);

    state.bones = B;

    // Guardar quats base
    for (const k of Object.keys(B)) saveBase(B[k]);

    state.bound = true;

    // Aplicar pose inicial (saca T-pose apenas bind)
    applyRelaxPose(1.0);
  }

  function applyRelaxPose(strength) {
    if (!state.bound) return;
    const B = state.bones;
    const p = POSE;
    const k = p.armsDown * strength;

    // hombros (ligero)
    setOffset(B.lShoulder, 0, 0,  p.shoulderRollZ * k);
    setOffset(B.rShoulder, 0, 0, -p.shoulderRollZ * k);

    // brazos arriba: bajar por Z, un poquito adelante por X
    setOffset(B.lUpperArm, p.upperArmForwardX * k, 0,  p.upperArmDownZ * k);
    setOffset(B.rUpperArm, p.upperArmForwardX * k, 0, -p.upperArmDownZ * k);

    // codos doblados
    setOffset(B.lLowerArm, p.elbowBendX * k, 0, 0);
    setOffset(B.rLowerArm, p.elbowBendX * k, 0, 0);

    // manos algo hacia adentro
    setOffset(B.lHand, 0, 0,  p.handsTurnZ * k);
    setOffset(B.rHand, 0, 0, -p.handsTurnZ * k);
  }

  /**
   * @returns {number} bobY (offset vertical en unidades del mundo)
   */
  function update(dt, moving) {
    state.t += dt;

    // suavizado walk 0..1
    const target = moving ? 1 : 0;
    const alpha = 1 - Math.exp(-dt * 6.0);
    state.walk = state.walk + (target - state.walk) * alpha;

    const w = state.walk;

    // fase más rápida cuando camina
    const freq = 1.4 + w * 4.8;
    const phase = state.t * (Math.PI * 2) * freq;

    // piernas desfasadas
    const l = Math.sin(phase);
    const r = Math.sin(phase + Math.PI);

    // idle
    const breathe = Math.sin(state.t * 2.0) * 0.06;
    const idleSway = Math.sin(state.t * 1.2) * 0.05;

    // torso
    const torsoRoll = idleSway * 0.18 + Math.cos(phase) * (WALK.torsoRoll * w);
    const hipsYaw = Math.sin(phase) * (WALK.hipsYaw * w);
    const chestYaw = -hipsYaw * (WALK.chestYaw / Math.max(1e-6, WALK.hipsYaw));

    // Arms swing around relaxed pose
    const armS = -Math.sin(phase) * (WALK.armSwing * w);
    const foreS = -Math.sin(phase + Math.PI * 0.25) * (WALK.forearmSwing * w);

    // Legs
    const lHip = l * (WALK.hipPitch * w);
    const rHip = r * (WALK.hipPitch * w);

    // knees bend mostly on forward swing
    const lKnee = Math.max(0, l) * (WALK.kneeBend * w);
    const rKnee = Math.max(0, r) * (WALK.kneeBend * w);

    // ankles: toe-off / heel-strike approximation
    const lAnk = (-Math.max(0, l) + Math.max(0, -l) * 0.7) * (WALK.anklePitch * w);
    const rAnk = (-Math.max(0, r) + Math.max(0, -r) * 0.7) * (WALK.anklePitch * w);

    if (state.bound) {
      const B = state.bones;

      // Primero, pose relajada (quita T pose). Se mezcla menos cuando camina para que el swing se note.
      const relaxStrength = 1.0 - 0.15 * w;
      applyRelaxPose(relaxStrength);

      // Hips / spine
      setOffset(B.hips,  0.06 * w, hipsYaw * 0.8, torsoRoll * 0.20);
      setOffset(B.spine, breathe * 0.09, chestYaw * 0.4, torsoRoll * 0.30);
      setOffset(B.chest, breathe * 0.13, chestYaw * 0.8, torsoRoll * 0.40);

      // Head: micro movimiento
      setOffset(B.neck,  breathe * 0.04, -chestYaw * 0.15, -torsoRoll * 0.10);
      setOffset(B.head,  breathe * 0.06, -chestYaw * 0.20, -torsoRoll * 0.12);

      // Brazos (sobre la pose relajada): swing en X
      // Nota: usamos setOffset de nuevo, por eso sumamos pose + swing aquí mismo
      // Para evitar pelear con applyRelaxPose, aplicamos swing principalmente en el "otro" eje (X) y un poco en Z.
      const p = POSE;
      const k = p.armsDown * relaxStrength;

      // Upper arms
      setOffset(B.lUpperArm,
        (p.upperArmForwardX * k) + (armS * 0.55),
        0,
        (p.upperArmDownZ * k) + (Math.cos(phase) * 0.08 * w)
      );
      setOffset(B.rUpperArm,
        (p.upperArmForwardX * k) + (-armS * 0.55),
        0,
        (-p.upperArmDownZ * k) + (-Math.cos(phase) * 0.08 * w)
      );

      // Forearms
      setOffset(B.lLowerArm, (p.elbowBendX * k) + (foreS * 0.65), 0, 0);
      setOffset(B.rLowerArm, (p.elbowBendX * k) + (-foreS * 0.65), 0, 0);

      // Hands small counter
      setOffset(B.lHand, 0, 0, (p.handsTurnZ * k) + (-foreS * 0.12));
      setOffset(B.rHand, 0, 0, (-p.handsTurnZ * k) + (foreS * 0.12));

      // Piernas
      setOffset(B.lUpperLeg, lHip, 0, 0);
      setOffset(B.rUpperLeg, rHip, 0, 0);
      setOffset(B.lLowerLeg, -lKnee * 0.85, 0, 0);
      setOffset(B.rLowerLeg, -rKnee * 0.85, 0, 0);
      setOffset(B.lFoot, lAnk, 0, 0);
      setOffset(B.rFoot, rAnk, 0, 0);
    }

    // Bob vertical (para sumar en avatar.position.y)
    const bobWalk = (1 - Math.cos(phase * 2)) * 0.5 * (WALK.bob * w);
    const bobIdle = Math.max(0, breathe) * 0.010;
    return bobIdle + bobWalk;
  }

  return { bind, update };
}
