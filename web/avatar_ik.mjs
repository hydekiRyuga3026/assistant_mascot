import * as THREE from "three";

/**
 * Solver corporal procedural ligero.
 * Ajustado para grounding más firme y mejor aislamiento de cabeza.
 */
export function createAvatarIKController(skel, options = {}) {
  const state = {
    enabled: true,
    targetGroundY: options.targetGroundY ?? 0.0,
    t: 0,
    smooth: {
      pelvisY: 0,
      pelvisZ: 0,
      pelvisRoll: 0,
      chestLean: 0,
      chestTwist: 0,
      headYaw: 0,
      headPitch: 0,
      headRoll: 0,
      weightShift: 0,
      leftHand: 0,
      rightHand: 0,
      leftPlant: 1,
      rightPlant: 1,
      grounding: 1,
      headIsolation: 0.95,
      bodyFollowHead: 0.03,
      settleWeight: 0.10,
      breathe: 0,
    },
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function damp(current, target, dt, speed = 8.0) {
    const a = 1.0 - Math.exp(-Math.max(0.0001, dt) * speed);
    return current + (target - current) * a;
  }

  function b() { return skel.bones; }

  function syncTargets(dt, targets = {}) {
    const s = state.smooth;
    s.pelvisY = damp(s.pelvisY, targets.pelvisHeight ?? 0, dt, 8.2);
    s.pelvisZ = damp(s.pelvisZ, targets.pelvisForward ?? 0, dt, 8.6);
    s.pelvisRoll = damp(s.pelvisRoll, targets.pelvisSway ?? 0, dt, 7.8);
    s.chestLean = damp(s.chestLean, targets.chestLean ?? 0, dt, 7.6);
    s.chestTwist = damp(s.chestTwist, targets.chestTwist ?? 0, dt, 7.2);
    s.headYaw = damp(s.headYaw, targets.headYaw ?? 0, dt, 7.2);
    s.headPitch = damp(s.headPitch, targets.headPitch ?? 0, dt, 7.2);
    s.headRoll = damp(s.headRoll, targets.headRoll ?? 0, dt, 7.2);
    s.weightShift = damp(s.weightShift, targets.balanceShift ?? 0, dt, 6.4);
    s.leftHand = damp(s.leftHand, targets.leftHandToKnee ?? 0, dt, 8.4);
    s.rightHand = damp(s.rightHand, targets.rightHandToKnee ?? 0, dt, 8.4);
    s.leftPlant = damp(s.leftPlant, targets.leftFootPlant ?? 1, dt, 11.0);
    s.rightPlant = damp(s.rightPlant, targets.rightFootPlant ?? 1, dt, 11.0);
    s.grounding = damp(s.grounding, targets.grounding ?? 1, dt, 8.8);
    s.headIsolation = damp(s.headIsolation, targets.headIsolation ?? 0.95, dt, 7.0);
    s.bodyFollowHead = damp(s.bodyFollowHead, targets.bodyFollowHead ?? 0.03, dt, 7.0);
    s.settleWeight = damp(s.settleWeight, targets.settleWeight ?? 0.10, dt, 6.6);
    s.breathe = damp(s.breathe, targets.breathe ?? 0.25, dt, 5.8);
  }

  function applyPelvisSolve() {
    const B = b();
    if (!B.hips) return;
    const s = state.smooth;
    const settle = Math.sin(state.t * 0.95) * 0.0025 * s.settleWeight;
    const breatheBob = Math.sin(state.t * 1.65) * 0.0025 * (0.4 + s.breathe);
    const plantAvg = (s.leftPlant + s.rightPlant) * 0.5;
    const groundedDrop = (1.0 - plantAvg) * 0.004 * s.grounding;

    skel.setPosOffset(B.hips, s.weightShift * 0.010, s.pelvisY + settle + breatheBob - groundedDrop, s.pelvisZ);
    skel.setOffset(B.hips, 0.02 + s.chestLean * 0.16, s.chestTwist * 0.18, s.pelvisRoll + s.weightShift * 0.07);
  }

  function applySpineSolve() {
    const B = b();
    const s = state.smooth;
    const bodyFollow = s.bodyFollowHead;
    const iso = s.headIsolation;
    const breathe = Math.sin(state.t * 1.65) * 0.006 * (0.5 + s.breathe);

    if (B.spine) skel.setOffset(B.spine, 0.008 + s.chestLean * 0.28 + breathe * 0.22, s.chestTwist * 0.22 + s.headYaw * bodyFollow * 0.10, -s.weightShift * 0.035);
    if (B.chest) skel.setOffset(B.chest, 0.012 + s.chestLean * 0.34 + breathe * 0.30, s.chestTwist * 0.34 + s.headYaw * bodyFollow * 0.14, -s.weightShift * 0.045 + s.headRoll * bodyFollow * 0.14);
    if (B.neck) skel.setOffset(B.neck, s.headPitch * (0.16 + 0.18 * iso), s.headYaw * (0.26 + 0.30 * iso), s.headRoll * (0.18 + 0.20 * iso));
    if (B.head) skel.setOffset(B.head, s.headPitch * (0.58 + 0.22 * iso), s.headYaw * (0.64 + 0.22 * iso), s.headRoll * (0.46 + 0.18 * iso));
  }

  function applyHandSupport() {
    const B = b();
    const l = clamp(state.smooth.leftHand, 0, 1);
    const r = clamp(state.smooth.rightHand, 0, 1);
    if (B.lUpperArm) skel.setOffset(B.lUpperArm, 0.08 * l, 0.02 * l, 1.08 - 0.28 * l);
    if (B.rUpperArm) skel.setOffset(B.rUpperArm, 0.08 * r, -0.02 * r, -1.08 + 0.28 * r);
    if (B.lLowerArm) skel.setOffset(B.lLowerArm, -0.14 - 0.72 * l, 0.015 * l, 0.06 * l);
    if (B.rLowerArm) skel.setOffset(B.rLowerArm, -0.14 - 0.72 * r, -0.015 * r, -0.06 * r);
    if (B.lHand) skel.setOffset(B.lHand, 0.04 + 0.20 * l, 0.03 * l, 0.08 * l);
    if (B.rHand) skel.setOffset(B.rHand, 0.04 + 0.20 * r, -0.03 * r, -0.08 * r);
  }

  function applyFootGrounding() {
    const B = b();
    const leftLift = 1 - clamp(state.smooth.leftPlant, 0, 1);
    const rightLift = 1 - clamp(state.smooth.rightPlant, 0, 1);
    const shift = state.smooth.weightShift;
    const grounded = state.smooth.grounding;

    if (B.lUpperLeg) skel.setOffset(B.lUpperLeg, 0.028 + leftLift * 0.08, 0, shift * 0.04);
    if (B.rUpperLeg) skel.setOffset(B.rUpperLeg, 0.028 + rightLift * 0.08, 0, -shift * 0.04);
    if (B.lLowerLeg) skel.setOffset(B.lLowerLeg, 0.060 + leftLift * 0.20 + (1 - grounded) * 0.03, 0, 0);
    if (B.rLowerLeg) skel.setOffset(B.rLowerLeg, 0.060 + rightLift * 0.20 + (1 - grounded) * 0.03, 0, 0);
    if (B.lFoot) skel.setOffset(B.lFoot, -0.040 - leftLift * 0.08, 0, shift * 0.012);
    if (B.rFoot) skel.setOffset(B.rFoot, -0.040 - rightLift * 0.08, 0, -shift * 0.012);
  }

  function update(dt, context = {}) {
    if (!state.enabled || !skel.ready || !skel.enabled) return;
    dt = Math.min(dt, 0.05);
    state.t += dt;

    const targets = context.targets || {};
    syncTargets(dt, targets);
    applyPelvisSolve();
    applySpineSolve();
    applyHandSupport();
    applyFootGrounding();
  }

  function setEnabled(v) {
    state.enabled = !!v;
  }

  return {
    update,
    setEnabled,
    get enabled() { return state.enabled; },
  };
}
