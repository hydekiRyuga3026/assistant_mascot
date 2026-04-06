import * as THREE from "three";

export function createAvatarTargets() {
  const state = {
    mode: "idle_relaxed",
    pelvisHeight: 0.0,
    pelvisForward: 0.0,
    pelvisSway: 0.0,
    chestLean: 0.0,
    chestTwist: 0.0,
    headYaw: 0.0,
    headPitch: 0.0,
    headRoll: 0.0,
    seatedWeight: 0.0,
    supportWeight: 0.0,
    standWeight: 1.0,
    leftHandToKnee: 0.0,
    rightHandToKnee: 0.0,
    leftFootPlant: 1.0,
    rightFootPlant: 1.0,
    grounding: 1.0,
    balanceShift: 0.0,
    breathe: 0.0,
    armRelax: 1.0,
    alertness: 0.0,
    headIsolation: 0.65,
    bodyFollowHead: 0.14,
    settleWeight: 0.0,
  };

  function setMode(mode) { state.mode = mode; }
  function blendTo(data = {}) { Object.assign(state, data); }

  function applySeatedCompact() {
    Object.assign(state, {
      mode: "startup_seated",
      pelvisHeight: -0.32,
      pelvisForward: 0.03,
      pelvisSway: 0.0,
      chestLean: 0.16,
      chestTwist: 0.02,
      headPitch: -0.03,
      headYaw: 0.03,
      headRoll: 0.0,
      seatedWeight: 1.0,
      supportWeight: 0.0,
      standWeight: 0.0,
      leftHandToKnee: 0.92,
      rightHandToKnee: 0.92,
      leftFootPlant: 1.0,
      rightFootPlant: 1.0,
      grounding: 1.0,
      balanceShift: 0.0,
      breathe: 0.18,
      armRelax: 0.74,
      alertness: 0.10,
      headIsolation: 0.84,
      bodyFollowHead: 0.06,
      settleWeight: 0.72,
    });
  }

  function applySupportUp() {
    Object.assign(state, {
      mode: "startup_support",
      pelvisHeight: -0.14,
      pelvisForward: 0.05,
      pelvisSway: 0.0,
      chestLean: 0.22,
      chestTwist: 0.0,
      headPitch: -0.01,
      headYaw: 0.0,
      headRoll: 0.0,
      seatedWeight: 0.28,
      supportWeight: 1.0,
      standWeight: 0.0,
      leftHandToKnee: 0.66,
      rightHandToKnee: 0.66,
      leftFootPlant: 1.0,
      rightFootPlant: 1.0,
      grounding: 1.0,
      balanceShift: 0.0,
      breathe: 0.12,
      armRelax: 0.62,
      alertness: 0.28,
      headIsolation: 0.88,
      bodyFollowHead: 0.04,
      settleWeight: 0.65,
    });
  }

  function applyPrepareStand(weight = 1.0) {
    const k = THREE.MathUtils.clamp(weight, 0, 1);
    Object.assign(state, {
      mode: "prepare_stand",
      pelvisHeight: THREE.MathUtils.lerp(-0.12, -0.02, k),
      pelvisForward: THREE.MathUtils.lerp(0.05, 0.015, k),
      pelvisSway: 0.0,
      chestLean: THREE.MathUtils.lerp(0.20, 0.06, k),
      chestTwist: 0.0,
      headPitch: THREE.MathUtils.lerp(-0.03, 0.0, k),
      headYaw: 0.0,
      headRoll: 0.0,
      seatedWeight: 1.0 - k,
      supportWeight: 0.9 - 0.55 * k,
      standWeight: 0.25 * k,
      leftHandToKnee: THREE.MathUtils.lerp(0.60, 0.15, k),
      rightHandToKnee: THREE.MathUtils.lerp(0.60, 0.15, k),
      leftFootPlant: 1.0,
      rightFootPlant: 1.0,
      grounding: 1.0,
      balanceShift: 0.0,
      breathe: 0.10,
      armRelax: THREE.MathUtils.lerp(0.64, 0.84, k),
      alertness: THREE.MathUtils.lerp(0.30, 0.46, k),
      headIsolation: THREE.MathUtils.lerp(0.86, 0.92, k),
      bodyFollowHead: THREE.MathUtils.lerp(0.05, 0.03, k),
      settleWeight: THREE.MathUtils.lerp(0.55, 0.24, k),
    });
  }

  function applyStandRelaxed() {
    Object.assign(state, {
      mode: "idle_relaxed",
      pelvisHeight: -0.008,
      pelvisForward: 0.0,
      pelvisSway: 0.0,
      chestLean: 0.015,
      chestTwist: 0.0,
      headPitch: 0.0,
      headYaw: 0.0,
      headRoll: 0.0,
      seatedWeight: 0.0,
      supportWeight: 0.0,
      standWeight: 1.0,
      leftHandToKnee: 0.0,
      rightHandToKnee: 0.0,
      leftFootPlant: 1.0,
      rightFootPlant: 1.0,
      grounding: 1.0,
      balanceShift: 0.0,
      breathe: 0.28,
      armRelax: 1.0,
      alertness: 0.18,
      headIsolation: 0.96,
      bodyFollowHead: 0.02,
      settleWeight: 0.10,
    });
  }

  function applyIdleObserve(side = 1) {
    const s = side >= 0 ? 1 : -1;
    Object.assign(state, {
      mode: "idle_observe",
      pelvisHeight: -0.006,
      pelvisForward: 0.0,
      pelvisSway: 0.005 * s,
      chestLean: 0.02,
      chestTwist: 0.012 * s,
      headPitch: -0.005,
      headYaw: 0.24 * s,
      headRoll: 0.018 * s,
      seatedWeight: 0.0,
      supportWeight: 0.0,
      standWeight: 1.0,
      leftHandToKnee: 0.0,
      rightHandToKnee: 0.0,
      leftFootPlant: 1.0,
      rightFootPlant: 1.0,
      grounding: 1.0,
      balanceShift: 0.025 * s,
      breathe: 0.24,
      armRelax: 0.98,
      alertness: 0.68,
      headIsolation: 0.98,
      bodyFollowHead: 0.02,
      settleWeight: 0.08,
    });
  }

  function applyMicroRebalance(side = 1) {
    const s = side >= 0 ? 1 : -1;
    Object.assign(state, {
      mode: "micro_rebalance",
      pelvisHeight: -0.012,
      pelvisForward: 0.0,
      pelvisSway: 0.020 * s,
      chestLean: 0.015,
      chestTwist: -0.012 * s,
      headPitch: 0.0,
      headYaw: 0.035 * s,
      headRoll: -0.008 * s,
      seatedWeight: 0.0,
      supportWeight: 0.0,
      standWeight: 1.0,
      leftHandToKnee: 0.0,
      rightHandToKnee: 0.0,
      leftFootPlant: s > 0 ? 0.94 : 1.0,
      rightFootPlant: s > 0 ? 1.0 : 0.94,
      grounding: 1.0,
      balanceShift: 0.08 * s,
      breathe: 0.18,
      armRelax: 0.98,
      alertness: 0.30,
      headIsolation: 0.94,
      bodyFollowHead: 0.03,
      settleWeight: 0.26,
    });
  }

  function applyWalk(dir = 1, speed = 0.8, cycle = 0) {
    const d = dir >= 0 ? 1 : -1;
    const k = THREE.MathUtils.clamp(speed, 0, 1);
    const stride = Math.sin(cycle);
    const liftL = Math.max(0, -stride);
    const liftR = Math.max(0, stride);
    Object.assign(state, {
      mode: "walk",
      pelvisHeight: -0.040 - Math.abs(Math.sin(cycle * 2.0)) * 0.020 * k,
      pelvisForward: 0.020 + 0.012 * k,
      pelvisSway: 0.024 * stride,
      chestLean: 0.070 + 0.040 * k,
      chestTwist: -0.120 * stride * k + 0.42 * d,
      headPitch: -0.012,
      headYaw: 0.18 * d,
      headRoll: -0.024 * stride,
      seatedWeight: 0.0,
      supportWeight: 0.0,
      standWeight: 1.0,
      leftHandToKnee: 0.0,
      rightHandToKnee: 0.0,
      leftFootPlant: 1.0 - liftL * 0.96,
      rightFootPlant: 1.0 - liftR * 0.96,
      grounding: 1.0,
      balanceShift: 0.18 * stride,
      breathe: 0.10,
      armRelax: 0.78,
      alertness: 0.68,
      headIsolation: 0.94,
      bodyFollowHead: 0.025,
      settleWeight: 0.22,
    });
  }

  function applyTurnInPlace(dir = 1, progress = 0) {
    const d = dir >= 0 ? 1 : -1;
    const p = THREE.MathUtils.clamp(progress, 0, 1);
    const spin = Math.sin(p * Math.PI * 2.0);
    Object.assign(state, {
      mode: "turn_in_place",
      pelvisHeight: -0.020,
      pelvisForward: 0.006,
      pelvisSway: 0.030 * spin * d,
      chestLean: 0.03,
      chestTwist: 0.18 * spin * d,
      headPitch: -0.004,
      headYaw: 0.42 * spin * d,
      headRoll: 0.012 * spin,
      seatedWeight: 0.0,
      supportWeight: 0.0,
      standWeight: 1.0,
      leftHandToKnee: 0.0,
      rightHandToKnee: 0.0,
      leftFootPlant: 0.92,
      rightFootPlant: 0.92,
      grounding: 1.0,
      balanceShift: 0.08 * spin * d,
      breathe: 0.16,
      armRelax: 0.90,
      alertness: 0.72,
      headIsolation: 0.94,
      bodyFollowHead: 0.04,
      settleWeight: 0.18,
    });
  }

  function applyWallLean(side = 1, progress = 1) {
    const s = side >= 0 ? 1 : -1;
    const p = THREE.MathUtils.clamp(progress, 0, 1);
    Object.assign(state, {
      mode: "wall_lean",
      pelvisHeight: -0.018,
      pelvisForward: 0.0,
      pelvisSway: 0.030 * s * p,
      chestLean: 0.025,
      chestTwist: 0.04 * s * p,
      headPitch: -0.008,
      headYaw: 0.20 * s,
      headRoll: 0.05 * s,
      seatedWeight: 0.0,
      supportWeight: 0.32 * p,
      standWeight: 1.0,
      leftHandToKnee: s > 0 ? 0.0 : 0.25 * p,
      rightHandToKnee: s > 0 ? 0.25 * p : 0.0,
      leftFootPlant: s > 0 ? 0.96 : 1.0,
      rightFootPlant: s > 0 ? 1.0 : 0.96,
      grounding: 1.0,
      balanceShift: 0.12 * s,
      breathe: 0.20,
      armRelax: 0.86,
      alertness: 0.44,
      headIsolation: 0.96,
      bodyFollowHead: 0.03,
      settleWeight: 0.16,
    });
  }

  function applySitRest(progress = 1) {
    const p = THREE.MathUtils.clamp(progress, 0, 1);
    Object.assign(state, {
      mode: "sit_rest",
      pelvisHeight: THREE.MathUtils.lerp(-0.05, -0.34, p),
      pelvisForward: THREE.MathUtils.lerp(0.00, 0.04, p),
      pelvisSway: 0.0,
      chestLean: THREE.MathUtils.lerp(0.03, 0.15, p),
      chestTwist: 0.0,
      headPitch: THREE.MathUtils.lerp(0.0, -0.02, p),
      headYaw: 0.0,
      headRoll: 0.0,
      seatedWeight: p,
      supportWeight: 0.45 * p,
      standWeight: 1.0 - 0.7 * p,
      leftHandToKnee: 0.55 * p,
      rightHandToKnee: 0.55 * p,
      leftFootPlant: 1.0,
      rightFootPlant: 1.0,
      grounding: 1.0,
      balanceShift: 0.0,
      breathe: 0.15,
      armRelax: 0.72,
      alertness: 0.22,
      headIsolation: 0.92,
      bodyFollowHead: 0.04,
      settleWeight: 0.40,
    });
  }

  return {
    state,
    setMode,
    blendTo,
    applySeatedCompact,
    applySupportUp,
    applyPrepareStand,
    applyStandRelaxed,
    applyIdleObserve,
    applyMicroRebalance,
    applyWalk,
    applyTurnInPlace,
    applyWallLean,
    applySitRest,
  };
}
