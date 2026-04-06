/**
 * Librería de poses maestras.
 *
 * Aquí viven las poses reutilizables del avatar.
 * NO contiene render, NO contiene carga del modelo, NO contiene bucle principal.
 *
 * Cada pose recibe:
 * - skel: controlador del esqueleto
 * - strength: intensidad 0..1
 */

export function applyRelaxPose(skel, strength = 1.0) {
  const b = skel.bones;
  const s = strength;

  skel.setOffset(b.lShoulder, 0, 0,  0.03 * s);
  skel.setOffset(b.rShoulder, 0, 0, -0.03 * s);

  skel.setOffset(b.lUpperArm, -0.03 * s, 0,  1.18 * s);
  skel.setOffset(b.rUpperArm, -0.03 * s, 0, -1.18 * s);

  skel.setOffset(b.lLowerArm, -0.06 * s, 0, 0);
  skel.setOffset(b.rLowerArm, -0.06 * s, 0, 0);

  skel.setOffset(b.lHand, 0, 0,  0.02 * s);
  skel.setOffset(b.rHand, 0, 0, -0.02 * s);

  skel.setOffset(b.lUpperLeg, 0.02 * s, 0, 0);
  skel.setOffset(b.rUpperLeg, 0.02 * s, 0, 0);
  skel.setOffset(b.lLowerLeg, 0.02 * s, 0, 0);
  skel.setOffset(b.rLowerLeg, 0.02 * s, 0, 0);
}

export function applyCrossLegPose(skel, strength = 1.0) {
  const b = skel.bones;
  const s = strength;
  skel.resetBonePositions();

  skel.setPosOffset(b.hips, 0, -0.36 * s, 0.02 * s);

  skel.setOffset(b.hips, 0.24 * s, 0, 0);
  skel.setOffset(b.spine, 0.20 * s, 0, 0);
  skel.setOffset(b.chest, 0.12 * s, 0, 0);
  skel.setOffset(b.neck, -0.02 * s, 0, 0);
  skel.setOffset(b.head, -0.04 * s, 0.06 * s, 0);

  skel.setOffset(b.lShoulder, 0.02 * s, 0, 0.08 * s);
  skel.setOffset(b.rShoulder, 0.02 * s, 0, -0.08 * s);

  skel.setOffset(b.lUpperArm, 0.84 * s, 0.12 * s, 0.56 * s);
  skel.setOffset(b.rUpperArm, 0.84 * s, -0.12 * s, -0.56 * s);

  skel.setOffset(b.lLowerArm, -1.34 * s, 0, 0.16 * s);
  skel.setOffset(b.rLowerArm, -1.34 * s, 0, -0.16 * s);

  skel.setOffset(b.lHand, 0.22 * s, 0.10 * s, 0.08 * s);
  skel.setOffset(b.rHand, 0.22 * s, -0.10 * s, -0.08 * s);

  skel.setOffset(b.lUpperLeg, -1.46 * s, 0.30 * s, 0.72 * s);
  skel.setOffset(b.rUpperLeg, -1.46 * s, -0.30 * s, -0.72 * s);

  skel.setOffset(b.lLowerLeg, 2.10 * s, -0.12 * s, -0.90 * s);
  skel.setOffset(b.rLowerLeg, 2.10 * s, 0.12 * s, 0.90 * s);

  skel.setOffset(b.lFoot, -0.68 * s, 0, -0.24 * s);
  skel.setOffset(b.rFoot, -0.68 * s, 0, 0.24 * s);
}

export function applySupportPose(skel, strength = 1.0) {
  const b = skel.bones;
  const s = strength;
  skel.resetBonePositions();

  skel.setPosOffset(b.hips, 0, -0.16 * s, 0.05 * s);

  skel.setOffset(b.hips, 0.44 * s, 0, 0);
  skel.setOffset(b.spine, 0.30 * s, 0, 0);
  skel.setOffset(b.chest, 0.18 * s, 0, 0);
  skel.setOffset(b.neck, -0.02 * s, 0, 0);
  skel.setOffset(b.head, -0.03 * s, 0, 0);

  skel.setOffset(b.lShoulder, 0.04 * s, 0, 0.08 * s);
  skel.setOffset(b.rShoulder, 0.04 * s, 0, -0.08 * s);

  skel.setOffset(b.lUpperArm, 0.64 * s, 0, 0.54 * s);
  skel.setOffset(b.rUpperArm, 0.64 * s, 0, -0.54 * s);
  skel.setOffset(b.lLowerArm, -1.05 * s, 0, 0.10 * s);
  skel.setOffset(b.rLowerArm, -1.05 * s, 0, -0.10 * s);

  skel.setOffset(b.lHand, 0.18 * s, 0, 0.06 * s);
  skel.setOffset(b.rHand, 0.18 * s, 0, -0.06 * s);

  skel.setOffset(b.lUpperLeg, -0.92 * s, 0.03 * s, 0.02 * s);
  skel.setOffset(b.rUpperLeg, -0.92 * s, -0.03 * s, -0.02 * s);
  skel.setOffset(b.lLowerLeg, 1.92 * s, 0, 0);
  skel.setOffset(b.rLowerLeg, 1.92 * s, 0, 0);
  skel.setOffset(b.lFoot, -0.50 * s, 0, 0);
  skel.setOffset(b.rFoot, -0.50 * s, 0, 0);
}

export function applyIdlePose(skel, timeSec = 0) {
  const b = skel.bones;
  const breathe = Math.sin(timeSec * 1.8) * 0.016;
  const sway = Math.sin(timeSec * 0.85) * 0.010;
  const headYaw = Math.sin(timeSec * 0.55) * 0.012;

  applyRelaxPose(skel, 1.0);

  skel.setOffset(b.hips, 0.01 + breathe * 0.25, 0, sway * 0.45);
  skel.setOffset(b.spine, breathe * 0.22, 0, sway * 0.35);
  skel.setOffset(b.chest, breathe * 0.42, 0, sway * 0.55);
  skel.setOffset(b.neck, 0, headYaw * 0.45, -sway * 0.12);
  skel.setOffset(b.head, breathe * 0.10, headYaw, -sway * 0.18);

  skel.setOffset(b.lUpperArm, -0.03, 0, 1.18 + sway * 0.18);
  skel.setOffset(b.rUpperArm, -0.03, 0, -1.18 + sway * 0.18);
  skel.setOffset(b.lLowerArm, -0.06 + breathe * 0.12, 0, 0);
  skel.setOffset(b.rLowerArm, -0.06 + breathe * 0.12, 0, 0);
}

export const AvatarPoseLibrary = {
  relax: applyRelaxPose,
  cross_leg: applyCrossLegPose,
  support: applySupportPose,
  idle: applyIdlePose,
};
