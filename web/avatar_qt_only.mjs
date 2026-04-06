import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createAvatarSkeletonController } from "./avatar_skeleton.mjs";
import { createAvatarIKController } from "./avatar_ik.mjs";
import { AvatarPoseLibrary } from "./avatar_pose_library.mjs";
import { createAvatarMotionController } from "./avatar_motion_controller.mjs";
import { createAvatarConstraints } from "./avatar_constraints.mjs";
import { createAvatarTargets } from "./avatar_targets.mjs";
import { createAvatarTurnManager } from "./avatar_turn_manager.mjs";
import { createAvatarYawMaster } from "./avatar_yaw_master.mjs";

const RUNTIME_VERSION = "yaw-sync-20260402-cleanstart-v49";
let runtimeReady = false;
let runtimeError = "";
const pendingYawCommands = [];
const bootDiag = (window.__avatarBootDiagnostics = window.__avatarBootDiagnostics || {});
bootDiag.lastError = bootDiag.lastError || "";
bootDiag.lastRejection = bootDiag.lastRejection || "";
bootDiag.moduleError = bootDiag.moduleError || "";
bootDiag.webglError = bootDiag.webglError || "";
bootDiag.webgl = bootDiag.webgl || "";
bootDiag.renderer = bootDiag.renderer || "";
bootDiag.modelLoaded = !!bootDiag.modelLoaded;
bootDiag.visualReady = !!bootDiag.visualReady;
bootDiag.runtimeReady = !!bootDiag.runtimeReady;
bootDiag.fullReady = !!bootDiag.fullReady;
bootDiag.version = RUNTIME_VERSION;
bootDiag.phase = bootDiag.phase || "module-start";
window.__avatarRuntimeReady__ = !!bootDiag.runtimeReady;
window.__avatarModelLoaded__ = !!bootDiag.modelLoaded;
window.__avatarVisualReady__ = !!bootDiag.visualReady;

function wrapYaw(v) {
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
}

const VTUBER_URL = "./assets/AvatarSample_A.vrm";
const DESIRED_HEIGHT = 1.58;

const scene = new THREE.Scene();
scene.background = null;

const camera = new THREE.PerspectiveCamera(24, innerWidth / innerHeight, 0.01, 100);
camera.position.set(0, -0.42, 9.6);
camera.lookAt(0, -0.48, 0);

function probeWebGL() {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    if (!gl) return { ok: false, reason: "webgl-unavailable" };
    const version = gl.getParameter(gl.VERSION) || "unknown";
    return { ok: true, reason: String(version) };
  } catch (err) {
    return { ok: false, reason: String(err?.message || err || "webgl-probe-failed") };
  }
}

let renderer = null;
let currentModel = null;

const webglProbe = probeWebGL();
bootDiag.webgl = webglProbe.reason || "";
if (!webglProbe.ok) {
  // En Qt WebEngine el probe puede fallar aunque WebGL termine funcionando.
  // No abortamos aquí; usamos el resultado real de crear el renderer.
  bootDiag.webglError = webglProbe.reason || "webgl-unavailable";
  bootDiag.phase = "webgl-probe-warning";
}

function tryCreateRenderer(opts = {}) {
  const antialias = opts.antialias ?? true;
  return new THREE.WebGLRenderer({
    antialias,
    alpha: true,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
    failIfMajorPerformanceCaveat: false,
    preserveDrawingBuffer: false,
  });
}

async function initRendererWithRetry() {
  const attempts = [
    { antialias: true, delay: 0 },
    { antialias: false, delay: 250 },
    { antialias: false, delay: 700 },
  ];
  let lastErr = null;
  for (const cfg of attempts) {
    if (cfg.delay) {
      await new Promise((resolve) => setTimeout(resolve, cfg.delay));
    }
    try {
      const r = tryCreateRenderer({ antialias: cfg.antialias });
      r.setPixelRatio(Math.min(devicePixelRatio, 1.5));
      r.setSize(innerWidth, innerHeight);
      r.setClearColor(0x000000, 0);
      r.outputColorSpace = THREE.SRGBColorSpace;
      document.body.appendChild(r.domElement);
      bootDiag.renderer = `ok:${cfg.antialias ? "aa" : "noaa"}`;
      if (bootDiag.webglError && bootDiag.webglError.includes("webgl-unavailable")) {
        bootDiag.webgl = bootDiag.webgl || "probe-failed-renderer-ok";
        bootDiag.webglError = "";
      }
      bootDiag.phase = "renderer-ok";
      return r;
    } catch (err) {
      lastErr = err;
      bootDiag.renderer = String(err?.message || err || "renderer-init-failed");
      bootDiag.phase = "renderer-retry";
      console.warn("renderer-retry", err);
    }
  }
  throw lastErr || new Error("renderer-init-failed");
}

try {
  // El host Qt puede necesitar un pequeño margen antes de que ANGLE/D3D11 quede listo.
  // Dejamos la inicialización real dentro de la rutina async.
} catch (err) {
}
scene.add(new THREE.AmbientLight(0xffffff, 1.0));

const avatarRoot = new THREE.Group();
avatarRoot.scale.setScalar(1.08);
scene.add(avatarRoot);

const avatarOrientationPivot = new THREE.Group();
avatarRoot.add(avatarOrientationPivot);

const avatarVisualRoot = new THREE.Group();
avatarOrientationPivot.add(avatarVisualRoot);

function reportFatal(msg) {
  const text = String(msg || "avatar-failed");
  runtimeError = text;
  runtimeReady = false;
  bootDiag.lastError = text;
  bootDiag.runtimeReady = false;
  bootDiag.fullReady = false;
  bootDiag.visualReady = !!(renderer && currentModel);
  bootDiag.phase = bootDiag.phase || "fatal";
  window.__avatarRuntimeReady__ = false;
  window.__avatarVisualReady__ = !!bootDiag.visualReady;
  if (typeof window.__showAvatarFatalError === "function") window.__showAvatarFatalError(text);
}
let defaultScale = 1.08;
let currentScale = defaultScale;
let skeletonController = null;
let ikController = null;
let heavyMotionController = null;
let constraintsController = null;
let targets = null;
let turnManager = null;
let yawMaster = null;
let locomotionState = { moving: false, dir: 1, speed: 0.0, action: "idle", actionProgress: 0.0, edgeSide: 1 };
const headLookState = { targetYaw: 0, targetPitch: 0, currentYaw: 0, currentPitch: 0, enabled: true, userEnabled: true };
const manualTurnCueState = {
  active: false,
  token: 0,
  dir: 0,
  requestedDeg: 0,
  saveMode: "none",
  stage: "idle",
  stageTime: 0,
  anticipationSec: 0.14,
  settleSec: 0.20,
  extraTurnSec: 0.12,
};
const spinSequenceState = { active: false, token: 0 };

function buildYawDebug() {
  return yawMaster?.getDebug ? yawMaster.getDebug() : {
    currentYawDeg: THREE.MathUtils.radToDeg(avatarOrientationPivot.rotation.y || 0),
    targetYawDeg: THREE.MathUtils.radToDeg(avatarOrientationPivot.rotation.y || 0),
    deltaYawDeg: 0,
    isRotating: false,
    turnSteps45: 0,
    turnCommandCount: 0,
    lastCommandDeg: 0,
    facingLabel: turnManager?.classifyYaw ? turnManager.classifyYaw(avatarOrientationPivot.rotation.y || 0) : "front",
    source: "idle",
    trained: false,
    mode: "auto",
  };
}

let heavyEnabled = true;
let ikEnabled = true;

const baseAvatarY = -1.48;
const TASKBAR_FLOOR_BIAS = -0.42;
const TASKBAR_FLOOR_MIN = -0.54;
const TASKBAR_FLOOR_MAX = -0.22;
let floorBias = 0.0;
let taskbarMode = false;

const clock = new THREE.Clock();

function clampFloorBias() {
  if (taskbarMode) {
    floorBias = THREE.MathUtils.clamp(floorBias, TASKBAR_FLOOR_MIN, TASKBAR_FLOOR_MAX);
  } else {
    floorBias = THREE.MathUtils.clamp(floorBias, -1.35, 0.35);
  }
}

function applyAvatarPlacement() {
  clampFloorBias();
  avatarRoot.position.y = baseAvatarY + floorBias;
}

function applyRootScale() {
  avatarRoot.scale.setScalar(currentScale);
}

function makeMaterialFlat(mat) {
  if (!mat) return mat;
  const m = new THREE.MeshBasicMaterial({
    color: mat.color ? mat.color.clone() : new THREE.Color(0xffffff),
    map: mat.map || null,
    alphaMap: mat.alphaMap || null,
    transparent: !!(mat.transparent || mat.alphaMap || (typeof mat.opacity === "number" && mat.opacity < 1)),
    opacity: typeof mat.opacity === "number" ? mat.opacity : 1,
    side: mat.side ?? THREE.FrontSide,
    depthWrite: true,
    toneMapped: false,
  });
  if ("alphaTest" in mat) m.alphaTest = mat.alphaTest || 0;
  if (mat.name) m.name = `${mat.name}_flat`;
  return m;
}

function flattenMaterials(root) {
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    if (Array.isArray(obj.material)) obj.material = obj.material.map((m) => makeMaterialFlat(m));
    else obj.material = makeMaterialFlat(obj.material);
  });
}

function fitAvatar(group) {
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  const h = Math.max(0.001, size.y);
  const scale = DESIRED_HEIGHT / h;
  group.scale.setScalar(scale);
  group.rotation.y = Math.PI;

  const box2 = new THREE.Box3().setFromObject(group);
  const center = box2.getCenter(new THREE.Vector3());
  const min = box2.min.clone();

  group.position.x -= center.x;
  group.position.z -= center.z;
  group.position.y -= min.y;
}

function applyStaticNeutralPose() {
  if (!skeletonController?.ready) return;
  AvatarPoseLibrary.relax(skeletonController, 1.0);
}

function syncControllerFlags() {
  if (ikController) ikController.setEnabled(ikEnabled);
  if (heavyMotionController) heavyMotionController.setHeavyMode(heavyEnabled);
}

async function loadAvatar() {
  bootDiag.phase = "avatar-loading";
  if (currentModel) {
    avatarVisualRoot.remove(currentModel);
    currentModel = null;
    bootDiag.modelLoaded = false;
    bootDiag.visualReady = false;
    bootDiag.fullReady = false;
    skeletonController = null;
    ikController = null;
    heavyMotionController = null;
    constraintsController = null;
    targets = null;
  }

  avatarOrientationPivot.rotation.set(0, 0, 0);

  const loader = new GLTFLoader();

  try {
    const gltf = await loader.loadAsync(VTUBER_URL);
    const model = gltf.scene || gltf.scenes?.[0];
    if (!model) throw new Error("El modelo no contiene scene.");

    flattenMaterials(model);
    fitAvatar(model);

    currentModel = model;
    avatarVisualRoot.add(model);
    bootDiag.modelLoaded = true;
    bootDiag.visualReady = !!renderer;
    bootDiag.fullReady = false;
    window.__avatarModelLoaded__ = true;
    window.__avatarVisualReady__ = !!bootDiag.visualReady;
    bootDiag.phase = "model-loaded";

    skeletonController = createAvatarSkeletonController(model);
    if (skeletonController?.ready) {
      constraintsController = createAvatarConstraints();
      targets = createAvatarTargets();
      ikController = createAvatarIKController(skeletonController, { targetGroundY: 0.0 });
      const initialPivotYaw = wrapYaw(avatarOrientationPivot.rotation.y || 0);
      turnManager = createAvatarTurnManager({ avatarRoot: avatarOrientationPivot, frontYaw: initialPivotYaw });
      yawMaster = createAvatarYawMaster({ pivot: avatarOrientationPivot, turnManager });
      yawMaster?.setZeroFromCurrent?.();
      runtimeReady = true;
      runtimeError = "";
      bootDiag.runtimeReady = true;
      bootDiag.fullReady = true;
      window.__avatarRuntimeReady__ = true;
      window.__avatarVisualReady__ = true;
      bootDiag.phase = "runtime-ready";
      while (pendingYawCommands.length) {
        const job = pendingYawCommands.shift();
        try { yawMaster.rotateByDegrees(job.deg, job.saveMode || "none"); } catch {}
      }
      heavyMotionController = createAvatarMotionController({
        skel: skeletonController,
        targets,
        constraints: constraintsController,
        ik: ikController,
      });

      syncControllerFlags();
      applyStaticNeutralPose();
    } else {
      runtimeReady = false;
      bootDiag.runtimeReady = false;
      bootDiag.fullReady = false;
      bootDiag.visualReady = !!(renderer && currentModel);
      window.__avatarRuntimeReady__ = false;
      bootDiag.modelLoaded = !!currentModel;
      window.__avatarModelLoaded__ = !!currentModel;
      window.__avatarVisualReady__ = !!bootDiag.visualReady;
      bootDiag.phase = "skeleton-not-ready";
      reportFatal("skeleton-not-ready");
    }
  } catch (err) {
    runtimeReady = false;
    bootDiag.runtimeReady = false;
    bootDiag.fullReady = false;
    bootDiag.visualReady = false;
    window.__avatarRuntimeReady__ = false;
    window.__avatarVisualReady__ = false;
    bootDiag.modelLoaded = false;
    bootDiag.visualReady = false;
    bootDiag.fullReady = false;
    window.__avatarModelLoaded__ = false;
    bootDiag.phase = "avatar-load-failed";
    reportFatal(String(err?.message || err || "avatar-load-failed"));
    console.warn("Fallo al cargar VTuber.", err);
    console.warn("Error al cargar avatar", err);
  }

  applyAvatarPlacement();
  applyRootScale();
}




function easeInOutCubic01(t) {
  const x = THREE.MathUtils.clamp(Number(t) || 0, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function beginManualTurnCue(deg = 0, saveMode = "none") {
  const value = Number(deg) || 0;
  if (Math.abs(value) < 0.001) return null;
  manualTurnCueState.token += 1;
  manualTurnCueState.active = true;
  manualTurnCueState.dir = value >= 0 ? 1 : -1;
  manualTurnCueState.requestedDeg = value;
  manualTurnCueState.saveMode = saveMode || "none";
  manualTurnCueState.stage = "anticipation";
  manualTurnCueState.stageTime = 0;
  headLookState.enabled = false;
  const token = manualTurnCueState.token;
  const delayMs = Math.max(90, Math.round(manualTurnCueState.anticipationSec * 1000));
  setTimeout(() => {
    if (manualTurnCueState.token !== token) return;
    try {
      if (!yawMaster?.rotateByDegrees) throw new Error("yaw-master-missing");
      yawMaster.rotateByDegrees(value, saveMode);
      manualTurnCueState.stage = "turning";
      manualTurnCueState.stageTime = 0;
      runtimeReady = !!turnManager;
    } catch (err) {
      manualTurnCueState.active = false;
      manualTurnCueState.stage = "idle";
      headLookState.enabled = !!headLookState.userEnabled;
      forceRotateYawDegreesNow(value, saveMode);
      runtimeError = String(err?.message || err || runtimeError || "manual-turn-failed");
    }
  }, delayMs);
  return { queued: true, requestedDeg: value, anticipationMs: delayMs };
}

function applyManualTurnCue(dt) {
  if (!manualTurnCueState.active || !skeletonController?.ready) return;
  manualTurnCueState.stageTime += Math.max(0.0001, dt);
  const B = skeletonController.bones || {};
  let k = 0;
  let dir = manualTurnCueState.dir || 1;
  const stage = manualTurnCueState.stage;
  if (stage === "anticipation") {
    const t = manualTurnCueState.stageTime / Math.max(0.001, manualTurnCueState.anticipationSec);
    k = easeInOutCubic01(t);
  } else if (stage === "turning") {
    const td = yawMaster?.getDebug ? yawMaster.getDebug() : null;
    const rotating = !!td?.isRotating || td?.mode === "manual";
    if (!rotating && manualTurnCueState.stageTime > manualTurnCueState.extraTurnSec) {
      manualTurnCueState.stage = "settle";
      manualTurnCueState.stageTime = 0;
      k = 1;
    } else {
      k = 0.72;
    }
  } else if (stage === "settle") {
    const t = manualTurnCueState.stageTime / Math.max(0.001, manualTurnCueState.settleSec);
    k = 1.0 - easeInOutCubic01(t);
    if (t >= 1) {
      manualTurnCueState.active = false;
      manualTurnCueState.stage = "idle";
      manualTurnCueState.stageTime = 0;
      headLookState.enabled = !!headLookState.userEnabled;
      return;
    }
  }

  const yawLead = 0.10 * dir * k;
  const chestYaw = 0.075 * dir * k;
  const spineYaw = 0.052 * dir * k;
  const headYaw = 0.18 * dir * k;
  const headRoll = -0.038 * dir * k;
  const chestRoll = -0.022 * dir * k;

  if (B.hips) skeletonController.setOffset(B.hips, 0.008 * k, 0.022 * dir * k, chestRoll * 0.7);
  if (B.spine) skeletonController.setOffset(B.spine, 0.012 * k, spineYaw, chestRoll * 0.85);
  if (B.chest) skeletonController.setOffset(B.chest, 0.018 * k, chestYaw + yawLead * 0.45, chestRoll);
  if (B.neck) skeletonController.setOffset(B.neck, 0.0, yawLead, headRoll * 0.35);
  if (B.head) skeletonController.setOffset(B.head, 0.0, headYaw, headRoll);
}

function applyHeadLook() {
  if (!headLookState.enabled || !skeletonController?.ready) return;
  const B = skeletonController.bones || {};
  const yaw = headLookState.currentYaw;
  const pitch = headLookState.currentPitch;
  if (B.neck) skeletonController.setOffset(B.neck, -pitch * 0.12, yaw * 0.22, 0);
  if (B.head) skeletonController.setOffset(B.head, -pitch * 0.18, yaw * 0.36, 0);
}


function runSpinSequence(totalDeg = 360, stepDeg = 45, intervalMs = 180) {
  if (!yawMaster?.isTrained || !yawMaster.isTrained()) return false;
  const total = Math.max(1, Math.round(Math.abs(Number(totalDeg) || 360) / Math.max(1, Math.abs(Number(stepDeg) || 45))));
  const sign = (Number(totalDeg) || 360) >= 0 ? 1 : -1;
  const step = Math.abs(Number(stepDeg) || 45) * sign;
  spinSequenceState.token += 1;
  const token = spinSequenceState.token;
  spinSequenceState.active = true;
  globalThis.__spinSequenceActive__ = true;
  let i = 0;
  const tick = () => {
    if (token !== spinSequenceState.token) return;
    if (i >= total) {
      spinSequenceState.active = false;
      globalThis.__spinSequenceActive__ = false;
      return;
    }
    try {
      if (yawMaster?.rotateByDegrees) yawMaster.rotateByDegrees(step, "auto");
      else forceRotateYawDegreesNow(step, "auto");
    } catch {
      forceRotateYawDegreesNow(step, "auto");
    }
    i += 1;
    setTimeout(tick, Math.max(80, Number(intervalMs) || 180));
  };
  tick();
  return true;
}

function forceRotateYawDegreesNow(deg, saveMode = "none") {
  const value = Number(deg) || 0;
  const current = wrapYaw(Number(avatarOrientationPivot?.rotation?.y || 0));
  const target = wrapYaw(current + THREE.MathUtils.degToRad(value));
  avatarOrientationPivot.rotation.y = target;
  if (turnManager?.cancelManualAndSnap) {
    turnManager.cancelManualAndSnap(target);
  } else {
    turnManager?.syncCurrentYaw?.(target);
  }
  if (yawMaster?.syncFromScene) yawMaster.syncFromScene();
  const facingLabel = turnManager?.classifyYaw ? turnManager.classifyYaw(target) : "front";
  if (["front","left","right","auto"].includes(saveMode) && yawMaster?.saveOrientation) {
    try { yawMaster.saveOrientation(saveMode); } catch {}
  }
  runtimeReady = !!turnManager;
  return {
    ok: true,
    immediate: true,
    currentYawDeg: THREE.MathUtils.radToDeg(target),
    targetYawDeg: THREE.MathUtils.radToDeg(target),
    deltaYawDeg: 0,
    isRotating: false,
    facingLabel,
    lastCommandDeg: value,
  };
}

window.desktopAvatarApp = {
  adjustScale(mult) {
    currentScale = THREE.MathUtils.clamp(currentScale * mult, 0.45, 1.55);
    applyRootScale();
  },
  resetScale() {
    currentScale = defaultScale;
    applyRootScale();
  },
  nudgeFloor(delta) {
    taskbarMode = false;
    floorBias = floorBias + delta;
    applyAvatarPlacement();
  },
  resetFloor() {
    taskbarMode = false;
    floorBias = 0.0;
    applyAvatarPlacement();
  },
  nudgeFloorForTaskbar(delta) {
    taskbarMode = true;
    floorBias = floorBias + delta;
    applyAvatarPlacement();
  },
  resetFloorForTaskbar() {
    taskbarMode = true;
    floorBias = TASKBAR_FLOOR_BIAS;
    applyAvatarPlacement();
  },
  setTaskbarMode() {
    taskbarMode = true;
    floorBias = TASKBAR_FLOOR_BIAS;
    applyAvatarPlacement();
  },
  autoFitToTaskbar() {
    taskbarMode = true;
    floorBias = TASKBAR_FLOOR_BIAS - 0.03;
    applyAvatarPlacement();
  },
  getDebugState() {
    const turnDebug = buildYawDebug();
    return {
      phase: heavyEnabled ? (heavyMotionController?.debug?.phase ?? "starting") : "procedural_paused",
      floorBias,
      ikEnabled,
      heavyEnabled,
      constraintsEnabled: !!constraintsController?.enabled,
      locomotion: locomotionState,
      facingYaw: THREE.MathUtils.degToRad(turnDebug?.currentYawDeg ?? 0),
      targetYaw: THREE.MathUtils.degToRad(turnDebug?.targetYawDeg ?? 0),
      facingLabel: turnDebug?.facingLabel ?? "front",
      turnMemory: turnManager?.getMemory ? turnManager.getMemory() : null,
      turnDebug: { ...turnDebug, spinSequenceActive: !!spinSequenceState.active },
    };
  },
  setLocomotionState(data = {}) {
    locomotionState = { ...locomotionState, ...data };
    if (heavyMotionController?.setLocomotion) heavyMotionController.setLocomotion(locomotionState);
  },
  rotateYawDegrees(deg, saveMode = "none") {
    const value = Number(deg) || 0;
    if (!yawMaster?.rotateByDegrees) {
      pendingYawCommands.push({ deg: value, saveMode });
      return forceRotateYawDegreesNow(value, saveMode);
    }
    try {
      const queued = beginManualTurnCue(value, saveMode);
      runtimeReady = !!turnManager;
      return {
        ...buildYawDebug(),
        queuedManualTurn: true,
        requestedDeg: value,
        anticipation: queued?.anticipationMs || 0,
      };
    } catch {
      return forceRotateYawDegreesNow(value, saveMode);
    }
  },
  forceRotateYawDegrees(deg, saveMode = "none") {
    return forceRotateYawDegreesNow(deg, saveMode);
  },
  saveCurrentTurn(label = null) {
    return yawMaster?.saveOrientation ? yawMaster.saveOrientation(label ?? "front") : null;
  },
  spinIfTrained() {
    return runSpinSequence(360, 45, 180);
  },
  spinByDegrees(totalDeg = 360, stepDeg = 45, intervalMs = 180) {
    return runSpinSequence(totalDeg, stepDeg, intervalMs);
  },
  isTurnTrained() {
    return yawMaster?.isTrained ? yawMaster.isTrained() : false;
  },
  getRuntimeInfo() {
    return {
      ready: !!renderer && !!runtimeReady && !!yawMaster && !!turnManager && !!skeletonController?.ready,
      visualReady: !!renderer && (!!currentModel || !!bootDiag.modelLoaded || !!bootDiag.visualReady),
      runtimeReady: !!renderer && (!!currentModel || !!bootDiag.modelLoaded) && (!!runtimeReady || !!bootDiag.runtimeReady),
      fullReady: !!renderer && !!runtimeReady && !!yawMaster && !!turnManager && !!skeletonController?.ready,
      version: (typeof RUNTIME_VERSION !== "undefined" ? RUNTIME_VERSION : "yaw-sync-20260330b"),
      pendingYawCommands: Array.isArray(pendingYawCommands) ? pendingYawCommands.length : 0,
      error: runtimeError || window.__avatarBootDiagnostics?.moduleError || window.__avatarBootDiagnostics?.webglError || window.__avatarBootDiagnostics?.lastError || window.__avatarBootDiagnostics?.lastRejection || "",
      renderer: bootDiag.renderer || (renderer ? "ok" : "missing"),
      webgl: bootDiag.webgl || "",
      modelLoaded: !!currentModel || !!bootDiag.modelLoaded,
      phase: bootDiag.phase || "runtime",
    };
  },

  setHeadLookTarget(nx = 0, ny = 0) {
    headLookState.targetYaw = THREE.MathUtils.clamp(Number(nx) || 0, -1, 1);
    headLookState.targetPitch = THREE.MathUtils.clamp(Number(ny) || 0, -1, 1);
    headLookState.enabled = true;
  },
  setHeadLookEnabled(v = true) {
    headLookState.userEnabled = !!v;
    if (!manualTurnCueState.active) headLookState.enabled = !!v;
  },

  skeletonOn() {
    if (skeletonController) skeletonController.setEnabled(true);
  },
  skeletonOff() {
    if (skeletonController) skeletonController.setEnabled(false);
  },
  ikOn() {
    ikEnabled = true;
    if (ikController) ikController.setEnabled(true);
  },
  ikOff() {
    ikEnabled = false;
    if (ikController) ikController.setEnabled(false);
    applyStaticNeutralPose();
  },
  heavyOn() {
    heavyEnabled = true;
    if (heavyMotionController) {
      heavyMotionController.setHeavyMode(true);
      heavyMotionController.restartIntro();
    }
  },
  heavyOff() {
    heavyEnabled = false;
    if (heavyMotionController) heavyMotionController.setHeavyMode(false);
    applyStaticNeutralPose();
  },
  restartIntro() {
    if (heavyMotionController) {
      heavyEnabled = true;
      heavyMotionController.setHeavyMode(true);
      heavyMotionController.restartIntro();
    }
  },
  poseCrossLeg() {
    if (skeletonController?.ready) AvatarPoseLibrary.cross_leg(skeletonController, 1.0);
  },
  poseSupport() {
    if (skeletonController?.ready) AvatarPoseLibrary.support(skeletonController, 1.0);
  },
  poseRelax() {
    if (skeletonController?.ready) AvatarPoseLibrary.relax(skeletonController, 1.0);
  },
};

(async () => {
  try {
    renderer = await initRendererWithRetry();
  } catch (err) {
    renderer = null;
    runtimeError = String(err?.message || err || "renderer-init-failed");
    bootDiag.renderer = runtimeError;
    bootDiag.phase = "renderer-failed";
    bootDiag.webglError = bootDiag.webglError || runtimeError;
    reportFatal(runtimeError);
    console.error("renderer-init-failed", err);
    return;
  }
  loadAvatar();
})();

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (renderer) renderer.setSize(innerWidth, innerHeight);
});

function animate() {
  requestAnimationFrame(animate);
  const dt = clock.getDelta();

  if (yawMaster?.update) yawMaster.update(dt, locomotionState);
  else if (turnManager?.update) turnManager.update(dt, locomotionState);

  if (heavyEnabled && heavyMotionController?.ready) {
    heavyMotionController.update(dt, { locomotion: locomotionState });
  } else if (skeletonController?.ready) {
    applyStaticNeutralPose();
  }

  const blend = 1.0 - Math.exp(-dt * 4.2);
  headLookState.currentYaw += (headLookState.targetYaw - headLookState.currentYaw) * blend;
  headLookState.currentPitch += (headLookState.targetPitch - headLookState.currentPitch) * blend;
  if (manualTurnCueState.active) applyManualTurnCue(dt);
  else applyHeadLook();

  if (renderer) renderer.render(scene, camera);
}
animate();

window.addEventListener("error", (ev) => { const msg = String(ev?.message || ev?.error || runtimeError || "runtime-error"); runtimeError = msg; bootDiag.lastError = msg; bootDiag.phase = bootDiag.phase || "window-error"; });
window.addEventListener("unhandledrejection", (ev) => { const msg = String(ev?.reason || runtimeError || "runtime-rejection"); runtimeError = msg; bootDiag.lastRejection = msg; bootDiag.phase = bootDiag.phase || "window-rejection"; });
