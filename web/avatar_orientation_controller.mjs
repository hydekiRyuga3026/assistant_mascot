import * as THREE from "three";

function wrapPi(v) {
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
}

function lerpAngleExp(current, target, dt, speed) {
  const delta = wrapPi(target - current);
  const alpha = 1.0 - Math.exp(-Math.max(0.0001, dt) * speed);
  return wrapPi(current + delta * alpha);
}

export function createAvatarOrientationController({ getYaw, setYaw, turnManager } = {}) {
  const state = {
    currentYaw: 0,
    targetYaw: 0,
    manualTargetYaw: null,
    manualSaveMode: "none",
    turnSteps45: 0,
    turnCommandCount: 0,
    lastCommandDeg: 0,
    isRotating: false,
    deltaYawDeg: 0,
    lastSource: "init",
  };

  function syncFromScene() {
    const yaw = wrapPi(Number(getYaw?.() || 0));
    state.currentYaw = yaw;
    if (state.manualTargetYaw == null) state.targetYaw = yaw;
    return yaw;
  }

  function rotateByDegrees(deg = 0, saveMode = "none") {
    const value = Number(deg) || 0;
    if (Math.abs(value) < 0.0001) return state.targetYaw;
    const yaw = syncFromScene();
    state.turnCommandCount += 1;
    state.turnSteps45 += Math.max(1, Math.round(Math.abs(value) / 45));
    state.lastCommandDeg = value;
    state.manualTargetYaw = wrapPi(yaw + THREE.MathUtils.degToRad(value));
    state.targetYaw = state.manualTargetYaw;
    state.manualSaveMode = saveMode || "none";
    state.isRotating = true;
    state.lastSource = "manual";
    turnManager?.cancelManualAndSnap?.(yaw);
    return state.targetYaw;
  }

  function saveCurrentOrientation(label = null) {
    const yaw = syncFromScene();
    return turnManager?.saveCurrentOrientationAtYaw ? turnManager.saveCurrentOrientationAtYaw(yaw, label) : null;
  }

  function snapCurrentTurn() {
    const yaw = syncFromScene();
    state.manualTargetYaw = null;
    state.targetYaw = yaw;
    state.isRotating = false;
    state.deltaYawDeg = 0;
    turnManager?.cancelManualAndSnap?.(yaw);
    return yaw;
  }

  function update(dt, locomotion = {}) {
    let current = syncFromScene();
    turnManager?.setLocomotion?.(locomotion);
    turnManager?.syncCurrentYaw?.(current);

    if (state.manualTargetYaw != null) {
      state.targetYaw = state.manualTargetYaw;
      state.lastSource = "manual";
    } else {
      state.targetYaw = turnManager?.computeTargetYaw ? turnManager.computeTargetYaw(locomotion, current) : current;
      state.lastSource = locomotion?.moving ? "locomotion" : (locomotion?.action || "idle");
    }

    const speed = state.manualTargetYaw != null ? 2.8 : (locomotion?.moving ? 3.6 : 3.0);
    const next = lerpAngleExp(current, state.targetYaw, dt, speed);
    state.currentYaw = next;
    setYaw?.(next);
    const delta = wrapPi(state.targetYaw - next);
    state.deltaYawDeg = THREE.MathUtils.radToDeg(delta);
    state.isRotating = Math.abs(state.deltaYawDeg) > 0.8;

    if (state.manualTargetYaw != null && Math.abs(state.deltaYawDeg) < 0.8) {
      setYaw?.(state.manualTargetYaw);
      state.currentYaw = state.manualTargetYaw;
      const saveMode = state.manualSaveMode;
      turnManager?.cancelManualAndSnap?.(state.currentYaw);
      if (["front","left","right","auto"].includes(saveMode)) {
        if (saveMode === "auto") turnManager?.saveCurrentOrientationAtYaw?.(state.currentYaw, null);
        else turnManager?.saveCurrentOrientationAtYaw?.(state.currentYaw, saveMode);
      }
      state.manualTargetYaw = null;
      state.manualSaveMode = "none";
      state.targetYaw = state.currentYaw;
      state.deltaYawDeg = 0;
      state.isRotating = false;
    }

    turnManager?.syncCurrentYaw?.(state.currentYaw);
    return state.currentYaw;
  }

  function getDebug() {
    return {
      currentYawDeg: THREE.MathUtils.radToDeg(state.currentYaw),
      targetYawDeg: THREE.MathUtils.radToDeg(state.targetYaw),
      deltaYawDeg: state.deltaYawDeg,
      isRotating: !!state.isRotating,
      turnSteps45: state.turnSteps45,
      turnCommandCount: state.turnCommandCount,
      lastCommandDeg: state.lastCommandDeg,
      facingLabel: turnManager?.classifyYaw ? turnManager.classifyYaw(state.currentYaw) : 'front',
      source: state.lastSource,
    };
  }

  syncFromScene();

  return { rotateByDegrees, saveCurrentOrientation, snapCurrentTurn, update, getDebug, syncFromScene, debug: state };
}
