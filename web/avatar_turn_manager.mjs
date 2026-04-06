import * as THREE from "three";

const TURN_MEMORY_KEY = "assistant_avatar_turn_memory_v1";

function wrapPi(v) {
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
}

function angleDist(a, b) {
  return Math.abs(wrapPi(a - b));
}

function lerpExp(current, target, dt, speed) {
  const alpha = 1.0 - Math.exp(-Math.max(0.0001, dt) * speed);
  return wrapPi(current + wrapPi(target - current) * alpha);
}

function radToDeg(v) {
  return THREE.MathUtils.radToDeg(v);
}

export function createAvatarTurnManager({ avatarRoot, frontYaw = 0 } = {}) {
  const defaultLeft = wrapPi(frontYaw + Math.PI * 0.5);
  const defaultRight = wrapPi(frontYaw - Math.PI * 0.5);

  function loadMemory() {
    try {
      const raw = localStorage.getItem(TURN_MEMORY_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || typeof data !== "object") return null;
      return data;
    } catch {
      return null;
    }
  }

  function saveMemory(mem) {
    try {
      localStorage.setItem(TURN_MEMORY_KEY, JSON.stringify(mem));
    } catch {}
  }

  const memory = Object.assign({
    frontYaw,
    leftYaw: defaultLeft,
    rightYaw: defaultRight,
    saves: { front: 0, left: 0, right: 0 },
    updatedAt: Date.now(),
  }, loadMemory() || {});

  memory.frontYaw = Number.isFinite(memory.frontYaw) ? wrapPi(memory.frontYaw) : frontYaw;
  memory.leftYaw = Number.isFinite(memory.leftYaw) ? wrapPi(memory.leftYaw) : defaultLeft;
  memory.rightYaw = Number.isFinite(memory.rightYaw) ? wrapPi(memory.rightYaw) : defaultRight;
  memory.saves = memory.saves || { front: 0, left: 0, right: 0 };

  const state = {
    currentYaw: wrapPi(avatarRoot?.rotation?.y ?? memory.frontYaw),
    targetYaw: wrapPi(avatarRoot?.rotation?.y ?? memory.frontYaw),
    frontYaw: memory.frontYaw,
    locomotion: { moving: false, dir: 1, action: "idle", edgeSide: 1 },
    facingLabel: "front",
    manualTargetYaw: null,
    manualSaveMode: "none",
    memory,
    turnSteps45: 0,
    turnCommandCount: 0,
    lastCommandDeg: 0,
    lastResolvedTargetDeg: 0,
    isRotating: false,
    rotationDeltaDeg: 0,
  };

  function rightProfileYaw() { return wrapPi(state.memory.rightYaw); }
  function leftProfileYaw() { return wrapPi(state.memory.leftYaw); }
  function backYaw() { return wrapPi(state.frontYaw + Math.PI); }

  function classifyYaw(yaw = state.currentYaw) {
    const front = state.frontYaw;
    const back = backYaw();
    const right = rightProfileYaw();
    const left = leftProfileYaw();
    const items = [
      ["front", angleDist(yaw, front)],
      ["back", angleDist(yaw, back)],
      ["right", angleDist(yaw, right)],
      ["left", angleDist(yaw, left)],
    ].sort((a, b) => a[1] - b[1]);
    return items[0][0];
  }

  function profileYawFor(dir = 1) {
    return dir >= 0 ? rightProfileYaw() : leftProfileYaw();
  }

  function wallYawFor(side = 1) {
    return side >= 0 ? rightProfileYaw() : leftProfileYaw();
  }

  function saveCurrentOrientationAtYaw(yawValue = state.currentYaw, forceLabel = null) {
    const yaw = wrapPi(Number.isFinite(yawValue) ? yawValue : state.currentYaw);
    const label = forceLabel || classifyYaw(yaw);
    if (label === "front") {
      state.frontYaw = yaw;
      state.memory.frontYaw = yaw;
      state.memory.saves.front = (state.memory.saves.front || 0) + 1;
    } else if (label === "left") {
      state.memory.leftYaw = yaw;
      state.memory.saves.left = (state.memory.saves.left || 0) + 1;
    } else if (label === "right") {
      state.memory.rightYaw = yaw;
      state.memory.saves.right = (state.memory.saves.right || 0) + 1;
    }
    state.memory.updatedAt = Date.now();
    saveMemory(state.memory);
    return { label, yaw };
  }

  function rotateByDegrees(deg = 0, saveMode = "none") {
    const turnDeg = Number(deg) || 0;
    const delta = THREE.MathUtils.degToRad(turnDeg);
    state.turnCommandCount += 1;
    state.lastCommandDeg = turnDeg;
    state.turnSteps45 += Math.round(Math.abs(turnDeg) / 45);
    state.manualTargetYaw = wrapPi(state.currentYaw + delta);
    state.targetYaw = state.manualTargetYaw;
    state.manualSaveMode = saveMode || "none";
    state.lastResolvedTargetDeg = radToDeg(state.targetYaw);
    return state.manualTargetYaw;
  }

  function avoidBackFacingTarget(target, loco = state.locomotion) {
    const back = backYaw();
    if (angleDist(target, back) < THREE.MathUtils.degToRad(30)) {
      const sign = (loco.edgeSide ?? loco.dir ?? 1) >= 0 ? 1 : -1;
      return wallYawFor(sign);
    }
    return target;
  }

  function resolveTarget(loco = state.locomotion) {
    const action = loco.action || "idle";
    let target = state.frontYaw;

    if (state.manualTargetYaw != null) return state.manualTargetYaw;

    if (loco.moving) {
      target = profileYawFor(loco.dir ?? 1);
    } else if (action === "turn_move") {
      target = profileYawFor(loco.dir ?? 1);
    } else if (action === "turn_wall" || action === "lean" || action === "sit") {
      target = wallYawFor(loco.edgeSide ?? loco.dir ?? 1);
    } else if (action === "observe" || action === "turn") {
      target = state.frontYaw;
    }

    return avoidBackFacingTarget(target, loco);
  }

  function syncCurrentYaw(yaw = state.currentYaw) {
    const resolved = wrapPi(Number.isFinite(yaw) ? yaw : (avatarRoot?.rotation?.y ?? state.currentYaw));
    state.currentYaw = resolved;
    if (state.manualTargetYaw == null) state.targetYaw = resolved;
    return resolved;
  }

  function setLocomotion(loco = {}) {
    state.locomotion = { ...state.locomotion, ...loco };
    if (state.manualTargetYaw == null) state.targetYaw = resolveTarget(state.locomotion);
  }

  function computeTargetYaw(loco = state.locomotion, currentYaw = state.currentYaw) {
    state.currentYaw = wrapPi(Number.isFinite(currentYaw) ? currentYaw : state.currentYaw);
    state.locomotion = { ...state.locomotion, ...loco };
    if (state.manualTargetYaw != null) return state.manualTargetYaw;
    state.targetYaw = resolveTarget(state.locomotion);
    return state.targetYaw;
  }

  function snapToCurrentYaw() {
    if (!avatarRoot) return;
    const yaw = wrapPi(avatarRoot.rotation.y || 0);
    state.currentYaw = yaw;
    if (state.manualTargetYaw == null) state.targetYaw = yaw;
  }

  function buildDebugSnapshot() {
    const delta = wrapPi(state.targetYaw - state.currentYaw);
    const deltaDeg = radToDeg(delta);
    state.rotationDeltaDeg = deltaDeg;
    state.isRotating = Math.abs(deltaDeg) > 0.9;
    state.lastResolvedTargetDeg = radToDeg(state.targetYaw);
    return {
      currentYawDeg: radToDeg(state.currentYaw),
      targetYawDeg: radToDeg(state.targetYaw),
      deltaYawDeg: deltaDeg,
      isRotating: state.isRotating,
      turnSteps45: state.turnSteps45,
      turnCommandCount: state.turnCommandCount,
      lastCommandDeg: state.lastCommandDeg,
      facingLabel: state.facingLabel,
    };
  }

  function update(dt, loco = null) {
    if (!avatarRoot) return;
    if (loco) setLocomotion(loco);

    const action = state.locomotion.action || "idle";
    const moving = !!state.locomotion.moving;
    const facing = classifyYaw(state.currentYaw);
    state.facingLabel = facing;
    let speed = moving ? 4.0 : ((action === "turn_move" || action === "turn_wall") ? 3.1 : 3.4);
    if (state.manualTargetYaw != null) speed = 2.4;
    if (facing === "back" && (moving || action === "turn_move" || action === "turn_wall")) {
      speed = Math.max(speed, 4.6);
    }

    state.currentYaw = lerpExp(state.currentYaw, state.targetYaw, dt, speed);
    avatarRoot.rotation.y = state.currentYaw;

    if (state.manualTargetYaw != null && angleDist(state.currentYaw, state.manualTargetYaw) < THREE.MathUtils.degToRad(1.2)) {
      state.currentYaw = state.manualTargetYaw;
      avatarRoot.rotation.y = state.currentYaw;
      const saveMode = state.manualSaveMode;
      state.manualTargetYaw = null;
      state.manualSaveMode = "none";
      if (saveMode === "front" || saveMode === "left" || saveMode === "right") {
        saveCurrentOrientationAtYaw(state.currentYaw, saveMode);
      } else if (saveMode === "auto") {
        const facingNow = classifyYaw(state.currentYaw);
        if (facingNow !== "back") saveCurrentOrientationAtYaw(state.currentYaw, facingNow);
      }
      state.targetYaw = resolveTarget(state.locomotion);
    }

    buildDebugSnapshot();
  }

  snapToCurrentYaw();
  buildDebugSnapshot();

  function cancelManualAndSnap(yaw = null) {
    const resolved = wrapPi(Number.isFinite(yaw) ? yaw : (avatarRoot?.rotation?.y ?? state.currentYaw));
    state.currentYaw = resolved;
    state.targetYaw = resolved;
    state.manualTargetYaw = null;
    state.manualSaveMode = "none";
    state.rotationDeltaDeg = 0;
    state.isRotating = false;
    if (avatarRoot) avatarRoot.rotation.y = resolved;
    return resolved;
  }

  return {
    setLocomotion,
    syncCurrentYaw,
    computeTargetYaw,
    update,
    rotateByDegrees,
    saveCurrentOrientation: saveCurrentOrientationAtYaw,
    saveCurrentOrientationAtYaw,
    classifyYaw,
    snapToCurrentYaw,
    cancelManualAndSnap,
    getMemory() {
      return JSON.parse(JSON.stringify(state.memory));
    },
    getDebug() {
      return buildDebugSnapshot();
    },
    debug: state,
  };
}
