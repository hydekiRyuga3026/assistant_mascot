import * as THREE from "three";

function wrapPi(v) {
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
}

function angleDelta(a, b) {
  return wrapPi(b - a);
}

function angleLerpExp(current, target, dt, speed) {
  const delta = angleDelta(current, target);
  const alpha = 1.0 - Math.exp(-Math.max(0.0001, dt) * speed);
  return wrapPi(current + delta * alpha);
}

function easeInOutCubic(t) {
  const x = Math.max(0, Math.min(1, Number(t) || 0));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function manualDurationForDegrees(deg = 45) {
  const amount = Math.abs(Number(deg) || 45);
  return THREE.MathUtils.clamp(0.26 + amount * 0.0065, 0.38, 0.82);
}

export function createAvatarYawMaster({ pivot, turnManager } = {}) {
  const state = {
    zeroYaw: wrapPi(pivot?.rotation?.y || 0),
    currentYaw: wrapPi(pivot?.rotation?.y || 0),
    targetYaw: wrapPi(pivot?.rotation?.y || 0),
    mode: "auto", // auto | manual | spin
    manualSaveMode: "none",
    manualStartYaw: wrapPi(pivot?.rotation?.y || 0),
    manualDuration: 0.56,
    manualElapsed: 0,
    lastCommandDeg: 0,
    turnSteps45: 0,
    turnCommandCount: 0,
    isRotating: false,
    deltaYawDeg: 0,
    spinRemaining: 0,
    spinVelocity: THREE.MathUtils.degToRad(220),
    source: "boot",
    learnedDegrees: 0,
    learnedCycles: 0,
  };



  function logicalYawFromScene(sceneYaw) {
    return wrapPi(sceneYaw - state.zeroYaw);
  }

  function sceneYawFromLogical(logicalYaw) {
    return wrapPi(state.zeroYaw + logicalYaw);
  }

  function setZeroFromCurrent() {
    state.zeroYaw = wrapPi(Number(pivot?.rotation?.y || state.currentYaw || 0));
    state.currentYaw = state.zeroYaw;
    state.targetYaw = state.zeroYaw;
    state.manualStartYaw = state.zeroYaw;
    turnManager?.cancelManualAndSnap?.(state.zeroYaw);
    turnManager?.syncCurrentYaw?.(state.zeroYaw);
    return state.zeroYaw;
  }

  function syncFromScene() {
    const yaw = wrapPi(Number(pivot?.rotation?.y || 0));
    state.currentYaw = yaw;
    if (!Number.isFinite(state.targetYaw)) state.targetYaw = yaw;
    return yaw;
  }

  function setYaw(yaw) {
    const resolved = wrapPi(Number(yaw || 0));
    if (pivot) pivot.rotation.y = resolved;
    state.currentYaw = resolved;
    turnManager?.syncCurrentYaw?.(resolved);
    return resolved;
  }

  function getTrained() {
    const mem = turnManager?.getMemory?.() || {};
    const saves = mem.saves || {};
    return !!(Number(saves.front || 0) >= 1 && Number(state.learnedCycles || 0) >= 1);
  }

  function saveOrientation(mode = "auto") {
    const yaw = syncFromScene();
    if (mode === "auto") return turnManager?.saveCurrentOrientationAtYaw?.(yaw, null) || null;
    return turnManager?.saveCurrentOrientationAtYaw?.(yaw, mode) || null;
  }

  function rotateByDegrees(deg = 0, saveMode = "none") {
    const value = Number(deg) || 0;
    if (Math.abs(value) < 0.001) return { currentYaw: state.currentYaw, targetYaw: state.targetYaw };
    const baseYaw = (state.mode === "manual" && state.isRotating) ? state.targetYaw : syncFromScene();
    const baseLogicalYaw = logicalYawFromScene(baseYaw);
    state.turnCommandCount += 1;
    state.turnSteps45 += Math.max(1, Math.round(Math.abs(value) / 45));
    state.lastCommandDeg = value;
    state.manualStartYaw = wrapPi(baseYaw);
    state.targetYaw = sceneYawFromLogical(baseLogicalYaw + THREE.MathUtils.degToRad(value));
    state.manualElapsed = 0;
    state.manualDuration = manualDurationForDegrees(value);
    state.mode = "manual";
    state.manualSaveMode = saveMode || "none";
    state.isRotating = true;
    state.source = "manual-step";
    if (["learn", "learn_auto", "auto_learn"].includes(saveMode || "none")) {
      state.learnedDegrees += Math.abs(value);
      state.learnedCycles = Math.max(state.learnedCycles, Math.floor(state.learnedDegrees / 360));
    }
    turnManager?.cancelManualAndSnap?.(baseYaw);
    turnManager?.syncCurrentYaw?.(baseYaw);
    return { currentYaw: state.currentYaw, targetYaw: state.targetYaw, lastCommandDeg: state.lastCommandDeg, duration: state.manualDuration };
  }

  function spinOnceIfTrained() {
    if (!getTrained()) return false;
    const yaw = syncFromScene();
    state.turnCommandCount += 1;
    state.turnSteps45 += 8;
    state.lastCommandDeg = 360;
    state.mode = "spin";
    state.source = "spin";
    state.spinRemaining = Math.PI * 2;
    state.targetYaw = yaw;
    state.isRotating = true;
    return true;
  }

  function computeAutoTarget(locomotion = {}) {
    turnManager?.setLocomotion?.(locomotion);
    const target = turnManager?.computeTargetYaw ? turnManager.computeTargetYaw(locomotion, state.currentYaw) : state.currentYaw;
    state.targetYaw = wrapPi(target);
    return state.targetYaw;
  }

  function update(dt, locomotion = {}) {
    const current = syncFromScene();

    if (state.mode === "spin") {
      const speed = state.spinVelocity;
      const step = Math.min(Math.abs(state.spinRemaining), speed * Math.max(0.0001, dt));
      if (step <= 0.00001) {
        state.mode = "auto";
        state.spinRemaining = 0;
      } else {
        const sign = state.spinRemaining >= 0 ? 1 : -1;
        const next = wrapPi(current + step * sign);
        setYaw(next);
        state.spinRemaining -= step * sign;
        state.deltaYawDeg = THREE.MathUtils.radToDeg(state.spinRemaining);
        state.isRotating = Math.abs(state.spinRemaining) > THREE.MathUtils.degToRad(1);
        if (!state.isRotating) {
          state.mode = "auto";
          state.spinRemaining = 0;
          state.deltaYawDeg = 0;
          turnManager?.syncCurrentYaw?.(state.currentYaw);
        }
        return state.currentYaw;
      }
    }

    if (state.mode === "manual") {
      state.manualElapsed += Math.max(0.0001, dt);
      const t = Math.max(0, Math.min(1, state.manualElapsed / Math.max(0.001, state.manualDuration || 0.56)));
      const eased = easeInOutCubic(t);
      const deltaFromStart = angleDelta(state.manualStartYaw, state.targetYaw);
      const next = wrapPi(state.manualStartYaw + deltaFromStart * eased);
      setYaw(next);
      const delta = angleDelta(state.currentYaw, state.targetYaw);
      state.deltaYawDeg = THREE.MathUtils.radToDeg(delta);
      state.isRotating = t < 0.999 && Math.abs(state.deltaYawDeg) > 0.25;
      if (t >= 0.999 || !state.isRotating) {
        setYaw(state.targetYaw);
        const saveMode = state.manualSaveMode;
        state.mode = "auto";
        state.manualSaveMode = "none";
        state.manualElapsed = 0;
        state.deltaYawDeg = 0;
        if (["front", "left", "right", "auto", "learn_auto", "auto_learn"].includes(saveMode)) {
          saveOrientation(saveMode === "learn_auto" ? "auto" : (saveMode === "auto_learn" ? "auto" : saveMode));
        }
      }
      return state.currentYaw;
    }

    const target = computeAutoTarget(locomotion);
    const next = angleLerpExp(current, target, dt, locomotion?.moving ? 4.0 : 3.2);
    setYaw(next);
    const delta = angleDelta(state.currentYaw, target);
    state.deltaYawDeg = THREE.MathUtils.radToDeg(delta);
    state.isRotating = Math.abs(state.deltaYawDeg) > 0.8;
    state.source = locomotion?.moving ? "locomotion" : (locomotion?.action || "idle");
    return state.currentYaw;
  }

  function getDebug() {
    const current = syncFromScene();
    const facingLabel = turnManager?.classifyYaw ? turnManager.classifyYaw(current) : "front";
    return {
      currentYawDeg: THREE.MathUtils.radToDeg(current),
      targetYawDeg: THREE.MathUtils.radToDeg(state.targetYaw),
      deltaYawDeg: state.deltaYawDeg,
      isRotating: !!state.isRotating,
      turnSteps45: state.turnSteps45,
      turnCommandCount: state.turnCommandCount,
      lastCommandDeg: state.lastCommandDeg,
      facingLabel,
      source: state.source,
      trained: getTrained(),
      mode: state.mode,
      learnedDegrees: Number(state.learnedDegrees || 0),
      learnedCycles: Number(state.learnedCycles || 0),
      zeroYawDeg: THREE.MathUtils.radToDeg(state.zeroYaw || 0),
      logicalCurrentYawDeg: THREE.MathUtils.radToDeg(logicalYawFromScene(current)),
      logicalTargetYawDeg: THREE.MathUtils.radToDeg(logicalYawFromScene(state.targetYaw)),
    };
  }

  return {
    rotateByDegrees,
    saveOrientation,
    spinOnceIfTrained,
    update,
    getDebug,
    syncFromScene,
    setZeroFromCurrent,
    isTrained: getTrained,
  };
}
