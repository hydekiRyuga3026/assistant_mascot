import * as THREE from "three";

/**
 * Módulo base del esqueleto.
 * - detecta huesos
 * - guarda pose base
 * - expone helpers para offsets
 *
 * La lógica de la secuencia de arranque ya NO vive aquí.
 */

export function createAvatarSkeletonController(root) {
  const state = {
    bound: false,
    bones: {},
    baseQuat: new Map(),
    basePos: new Map(),
    enabled: true,
  };

  const tmpEuler = new THREE.Euler(0, 0, 0, "XYZ");
  const tmpQuat = new THREE.Quaternion();

  function collectBones(rootObj) {
    const bones = [];
    rootObj.traverse((o) => { if (o && o.isBone) bones.push(o); });
    return bones;
  }

  function pick(bones, regexList) {
    for (const re of regexList) {
      const found = bones.find((b) => re.test(b.name));
      if (found) return found;
    }
    return null;
  }

  function saveBase(bone) {
    if (!bone) return;
    if (!state.baseQuat.has(bone.uuid)) {
      state.baseQuat.set(bone.uuid, bone.quaternion.clone());
      state.basePos.set(bone.uuid, bone.position.clone());
    }
  }

  function bind() {
    const bones = collectBones(root);
    const B = {};

    B.hips  = pick(bones, [/Hips/i, /Pelvis/i, /J_Bip_C_Hips/i]);
    B.spine = pick(bones, [/Spine/i, /J_Bip_C_Spine/i]);
    B.chest = pick(bones, [/Chest/i, /UpperChest/i, /J_Bip_C_Chest/i]);
    B.neck  = pick(bones, [/Neck/i, /J_Bip_C_Neck/i]);
    B.head  = pick(bones, [/Head/i, /J_Bip_C_Head/i]);

    B.lShoulder = pick(bones, [/LeftShoulder/i, /Shoulder_L/i, /L_Shoulder/i, /J_Bip_L_Shoulder/i]);
    B.rShoulder = pick(bones, [/RightShoulder/i, /Shoulder_R/i, /R_Shoulder/i, /J_Bip_R_Shoulder/i]);

    B.lUpperArm = pick(bones, [/LeftUpperArm/i, /UpperArm_L/i, /L_UpperArm/i, /J_Bip_L_UpperArm/i]);
    B.lLowerArm = pick(bones, [/LeftLowerArm/i, /LowerArm_L/i, /L_LowerArm/i, /J_Bip_L_LowerArm/i]);
    B.rUpperArm = pick(bones, [/RightUpperArm/i, /UpperArm_R/i, /R_UpperArm/i, /J_Bip_R_UpperArm/i]);
    B.rLowerArm = pick(bones, [/RightLowerArm/i, /LowerArm_R/i, /R_LowerArm/i, /J_Bip_R_LowerArm/i]);

    B.lHand = pick(bones, [/LeftHand/i, /Hand_L/i, /L_Hand/i, /J_Bip_L_Hand/i]);
    B.rHand = pick(bones, [/RightHand/i, /Hand_R/i, /R_Hand/i, /J_Bip_R_Hand/i]);

    B.lUpperLeg = pick(bones, [/LeftUpperLeg/i, /UpperLeg_L/i, /L_UpperLeg/i, /J_Bip_L_UpperLeg/i]);
    B.lLowerLeg = pick(bones, [/LeftLowerLeg/i, /LowerLeg_L/i, /L_LowerLeg/i, /J_Bip_L_LowerLeg/i]);
    B.rUpperLeg = pick(bones, [/RightUpperLeg/i, /UpperLeg_R/i, /R_UpperLeg/i, /J_Bip_R_UpperLeg/i]);
    B.rLowerLeg = pick(bones, [/RightLowerLeg/i, /LowerLeg_R/i, /R_LowerLeg/i, /J_Bip_R_LowerLeg/i]);

    B.lFoot = pick(bones, [/LeftFoot/i, /Foot_L/i, /L_Foot/i, /J_Bip_L_Foot/i]);
    B.rFoot = pick(bones, [/RightFoot/i, /Foot_R/i, /R_Foot/i, /J_Bip_R_Foot/i]);

    state.bones = B;
    Object.values(B).forEach(saveBase);
    state.bound = true;
  }

  function resetBonePositions() {
    for (const b of Object.values(state.bones)) {
      if (!b) continue;
      const baseP = state.basePos.get(b.uuid);
      if (baseP) b.position.copy(baseP);
    }
  }

  function setOffset(bone, rx = 0, ry = 0, rz = 0) {
    if (!bone) return;
    const base = state.baseQuat.get(bone.uuid);
    if (!base) return;
    tmpEuler.set(rx, ry, rz);
    tmpQuat.setFromEuler(tmpEuler);
    bone.quaternion.copy(base).multiply(tmpQuat);
  }

  function setPosOffset(bone, x = 0, y = 0, z = 0) {
    if (!bone) return;
    const base = state.basePos.get(bone.uuid);
    if (!base) return;
    bone.position.set(base.x + x, base.y + y, base.z + z);
  }

  function setEnabled(v) {
    state.enabled = !!v;
  }

  bind();

  return {
    get ready() { return state.bound; },
    get enabled() { return state.enabled; },
    bones: state.bones,
    resetBonePositions,
    setOffset,
    setPosOffset,
    setEnabled,
  };
}
