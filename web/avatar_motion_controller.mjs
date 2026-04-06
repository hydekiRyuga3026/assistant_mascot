import * as THREE from "three";
import { AvatarPoseLibrary } from "./avatar_pose_library.mjs";

export function createAvatarMotionController({ skel, ik, targets, constraints }) {
  const state = {
    enabled: true,
    ready: true,
    time: 0,
    phase: "startup_seated",
    seatedHold: 7.6,
    supportBlend: 2.1,
    riseBlend: 2.8,
    heavyMode: true,
    locomotion: { moving: false, dir: 1, speed: 0, action: "idle", actionProgress: 0, edgeSide: 1 },
    debug: { phase: "startup_seated", ik: true, constraints: true, heavyMode: true },
  };

  const tempEuler = new THREE.Euler(0, 0, 0, "XYZ");
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const smooth01 = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };

  function clampBone(key, bone) {
    if (!bone || !constraints || !constraints.enabled) return;
    tempEuler.setFromQuaternion(bone.quaternion, "XYZ");
    constraints.clampEuler(tempEuler, key);
    bone.quaternion.setFromEuler(tempEuler);
  }

  function applyConstraints() {
    if (!constraints || !constraints.enabled || !skel?.bones) return;
    for (const key of Object.keys(skel.bones)) clampBone(key, skel.bones[key]);
  }

  function restartIntro() {
    state.time = 0;
    state.phase = "startup_seated";
    state.debug.phase = state.phase;
  }

  function setHeavyMode(v) { state.heavyMode = !!v; state.debug.heavyMode = state.heavyMode; }
  function setEnabled(v) { state.enabled = !!v; }
  function setLocomotion(data = {}) { Object.assign(state.locomotion, data || {}); }

  function proceduralStandingBody(t, weight = 1.0) {
    const b = skel.bones;
    const breathe = Math.sin(t * 1.65) * 0.008 * weight;
    const sway = Math.sin(t * 0.56) * 0.0035 * weight;
    const settle = Math.sin(t * 0.92 + 0.7) * 0.0025 * weight;

    AvatarPoseLibrary.relax(skel, 1.0);

    if (b.hips) {
      skel.setPosOffset(b.hips, sway * 0.20, -0.004 + settle, 0.0);
      skel.setOffset(b.hips, 0.008 + breathe * 0.12, 0.0, sway * 0.55);
    }
    if (b.spine) skel.setOffset(b.spine, 0.006 + breathe * 0.28, 0.0, sway * 0.22);
    if (b.chest) skel.setOffset(b.chest, 0.010 + breathe * 0.38, 0.0, sway * 0.18);
    if (b.neck) skel.setOffset(b.neck, 0.0, 0.0, -sway * 0.06);
    if (b.head) skel.setOffset(b.head, breathe * 0.04, 0.0, -sway * 0.04);
    if (b.lUpperLeg) skel.setOffset(b.lUpperLeg, 0.015, 0.0, sway * 0.06);
    if (b.rUpperLeg) skel.setOffset(b.rUpperLeg, 0.015, 0.0, -sway * 0.06);
    if (b.lLowerLeg) skel.setOffset(b.lLowerLeg, 0.02, 0.0, 0.0);
    if (b.rLowerLeg) skel.setOffset(b.rLowerLeg, 0.02, 0.0, 0.0);
    if (b.lFoot) skel.setOffset(b.lFoot, -0.015, 0.0, 0.0);
    if (b.rFoot) skel.setOffset(b.rFoot, -0.015, 0.0, 0.0);
  }

  function proceduralObserve(t, side = 1, weight = 1.0) {
    const s = side >= 0 ? 1 : -1;
    const k = clamp01(weight);
    const b = skel.bones;
    proceduralStandingBody(t, 1.0);
    const eyeSettle = Math.sin(t * 1.1) * 0.006 * k;
    if (b.hips) skel.setOffset(b.hips, 0.008, 0.004 * s * k, 0.005 * s * k);
    if (b.chest) skel.setOffset(b.chest, 0.012, 0.012 * s * k, 0.006 * s * k);
    if (b.neck) skel.setOffset(b.neck, -0.002, 0.085 * s * k, 0.010 * s * k);
    if (b.head) skel.setOffset(b.head, -0.003 + eyeSettle * 0.2, 0.21 * s * k, 0.018 * s * k);
  }

  function proceduralRebalance(t, side = 1, weight = 1.0) {
    const s = side >= 0 ? 1 : -1;
    const k = clamp01(weight);
    const b = skel.bones;
    proceduralStandingBody(t, 1.0);
    const pulse = Math.sin(t * 1.8) * 0.006 * k;
    if (b.hips) {
      skel.setPosOffset(b.hips, 0.006 * s * k, -0.010 + pulse * 0.35, 0.0);
      skel.setOffset(b.hips, 0.010, -0.02 * s * k, 0.035 * s * k);
    }
    if (b.spine) skel.setOffset(b.spine, 0.008, 0.012 * s * k, -0.018 * s * k);
    if (b.chest) skel.setOffset(b.chest, 0.012, -0.016 * s * k, -0.020 * s * k);
    if (b.head) skel.setOffset(b.head, 0.0, 0.025 * s * k, 0.004 * s * k);
  }

  function proceduralWalk(t, dir = 1, speed = 0.8) {
    const d = dir >= 0 ? 1 : -1;
    const k = THREE.MathUtils.clamp(speed, 0, 1);
    const b = skel.bones;
    const cycle = t * (1.85 + 1.15 * k);
    const stride = Math.sin(cycle);
    const stride2 = Math.sin(cycle * 2.0);
    const liftL = Math.max(0, -stride);
    const liftR = Math.max(0, stride);
    const plantL = 1.0 - liftL;
    const plantR = 1.0 - liftR;
    const toeL = Math.max(0, stride);
    const toeR = Math.max(0, -stride);
    const lean = 0.082 + 0.028 * k;
    const hipDrop = -0.042 - Math.abs(stride2) * 0.022 * k;
    const profileYaw = d * 1.34;

    targets?.applyWalk?.(d, k, cycle);
    AvatarPoseLibrary.relax(skel, 1.0);

    if (b.hips) {
      skel.setPosOffset(b.hips, stride * 0.008, hipDrop, 0.0);
      skel.setOffset(b.hips, 0.035 + lean, profileYaw * 0.78, stride * 0.06);
    }
    if (b.spine) skel.setOffset(b.spine, 0.028 + lean * 0.22, profileYaw * 0.24 - stride * 0.04, -stride * 0.025);
    if (b.chest) skel.setOffset(b.chest, 0.044 + lean * 0.30, profileYaw * 0.34 - stride * 0.08, -stride * 0.04);
    if (b.neck) skel.setOffset(b.neck, -0.004, profileYaw * 0.06, stride * 0.006);
    if (b.head) skel.setOffset(b.head, -0.006, profileYaw * 0.04, -stride * 0.008);

    if (b.lUpperArm) skel.setOffset(b.lUpperArm, -0.08 - stride * 0.24 * k, profileYaw * 0.04, 0.92 - stride * 0.34 * k);
    if (b.rUpperArm) skel.setOffset(b.rUpperArm, -0.08 + stride * 0.24 * k, -profileYaw * 0.04, -0.92 + stride * 0.34 * k);
    if (b.lLowerArm) skel.setOffset(b.lLowerArm, -0.20 - Math.max(0, stride) * 0.22 * k, 0.0, 0.0);
    if (b.rLowerArm) skel.setOffset(b.rLowerArm, -0.20 - Math.max(0, -stride) * 0.22 * k, 0.0, 0.0);

    if (b.lUpperLeg) skel.setOffset(b.lUpperLeg, 0.18 + stride * 0.72 * k, profileYaw * 0.06, stride * 0.03);
    if (b.rUpperLeg) skel.setOffset(b.rUpperLeg, 0.18 - stride * 0.72 * k, -profileYaw * 0.06, -stride * 0.03);
    if (b.lLowerLeg) skel.setOffset(b.lLowerLeg, 0.20 + liftL * 1.05 * k + (1 - plantL) * 0.14, 0.0, 0.0);
    if (b.rLowerLeg) skel.setOffset(b.rLowerLeg, 0.20 + liftR * 1.05 * k + (1 - plantR) * 0.14, 0.0, 0.0);
    if (b.lFoot) skel.setOffset(b.lFoot, -0.14 - liftL * 0.22 * k + toeL * 0.28 * k, 0.0, stride * 0.02);
    if (b.rFoot) skel.setOffset(b.rFoot, -0.14 - liftR * 0.22 * k + toeR * 0.28 * k, 0.0, -stride * 0.02);
  }

  function proceduralTurnInPlace(t, dir = 1, progress = 0) {
    const d = dir >= 0 ? 1 : -1;
    const p = clamp01(progress);
    const arc = Math.sin(p * Math.PI * 2.0);
    const b = skel.bones;
    targets?.applyTurnInPlace?.(d, p);
    proceduralStandingBody(t, 1.0);
    if (b.hips) skel.setOffset(b.hips, 0.018, arc * 0.18 * d, arc * 0.03 * d);
    if (b.spine) skel.setOffset(b.spine, 0.014, arc * 0.14 * d, 0.0);
    if (b.chest) skel.setOffset(b.chest, 0.018, arc * 0.24 * d, 0.0);
    if (b.neck) skel.setOffset(b.neck, 0.0, arc * 0.38 * d, 0.0);
    if (b.head) skel.setOffset(b.head, -0.004, arc * 0.62 * d, 0.0);
    if (b.lUpperLeg) skel.setOffset(b.lUpperLeg, 0.04, arc * 0.06 * d, 0.04);
    if (b.rUpperLeg) skel.setOffset(b.rUpperLeg, 0.04, arc * 0.06 * d, -0.04);
    if (b.lFoot) skel.setOffset(b.lFoot, -0.04, arc * 0.08 * d, 0.02);
    if (b.rFoot) skel.setOffset(b.rFoot, -0.04, arc * 0.08 * d, -0.02);
  }

 function proceduralTurnToProfile(t, dir = 1, progress = 0) {
    const d = dir >= 0 ? 1 : -1;
    const p = smooth01(progress);
    const b = skel.bones;
    proceduralStandingBody(t, 1.0);
    const yaw = d * (0.18 + 1.08 * p);
    const settle = Math.sin(t * 2.2) * 0.01 * (1.0 - p);
    if (b.hips) skel.setOffset(b.hips, 0.02, yaw * 0.72, 0.02 * d + settle);
    if (b.spine) skel.setOffset(b.spine, 0.018, yaw * 0.20, -0.01 * d);
    if (b.chest) skel.setOffset(b.chest, 0.024, yaw * 0.28, -0.02 * d);
    if (b.neck) skel.setOffset(b.neck, 0.0, yaw * 0.06, 0.0);
    if (b.head) skel.setOffset(b.head, -0.004, yaw * 0.02, 0.0);
    if (b.lUpperLeg) skel.setOffset(b.lUpperLeg, 0.10 + 0.10 * p, 0.0, 0.04 * d);
    if (b.rUpperLeg) skel.setOffset(b.rUpperLeg, 0.10 + 0.10 * p, 0.0, -0.04 * d);
    if (b.lLowerLeg) skel.setOffset(b.lLowerLeg, 0.16 + 0.18 * p, 0.0, 0.0);
    if (b.rLowerLeg) skel.setOffset(b.rLowerLeg, 0.16 + 0.18 * p, 0.0, 0.0);
  }

  function proceduralTurnToWall(t, side = 1, progress = 0) {
    const s = side >= 0 ? 1 : -1;
    const p = smooth01(progress);
    const b = skel.bones;
    proceduralStandingBody(t, 1.0);

    // Giro lateral suave de ~90° con paso corto en los pies para que no parezca que patina.
    const yaw = s * (0.08 + 1.34 * p);
    const crouch = -0.010 * p;
    const step = Math.sin(p * Math.PI);
    const heel = Math.sin(p * Math.PI * 0.5);
    const toe = Math.max(0, Math.sin(p * Math.PI * 1.15));
    const lead = s > 0 ? 'r' : 'l';
    const trail = s > 0 ? 'l' : 'r';

    if (b.hips) {
      skel.setPosOffset(b.hips, 0.006 * s * step, crouch - 0.004 * step, 0.003 * step);
      skel.setOffset(b.hips, 0.028, yaw * 0.74, 0.028 * s + 0.010 * step * s);
    }
    if (b.spine) skel.setOffset(b.spine, 0.018, yaw * 0.18, -0.008 * s);
    if (b.chest) skel.setOffset(b.chest, 0.024, yaw * 0.24, -0.015 * s);
    if (b.neck) skel.setOffset(b.neck, 0.0, yaw * 0.05, 0.0);
    if (b.head) skel.setOffset(b.head, -0.003, yaw * 0.015, 0.0);

    // Brazos suaves, sin romper la silueta.
    if (b.lUpperArm) skel.setOffset(b.lUpperArm, -0.05, 0.0, 0.92 - 0.05 * step);
    if (b.rUpperArm) skel.setOffset(b.rUpperArm, -0.05, 0.0, -0.92 + 0.05 * step);

    // Paso de pivote: pie delantero se abre un poco, pie trasero empuja y pivota.
    const upperLead = b[`${lead}UpperLeg`];
    const lowerLead = b[`${lead}LowerLeg`];
    const footLead = b[`${lead}Foot`];
    const upperTrail = b[`${trail}UpperLeg`];
    const lowerTrail = b[`${trail}LowerLeg`];
    const footTrail = b[`${trail}Foot`];

    if (upperLead) skel.setOffset(upperLead, 0.11 + 0.14 * step, yaw * 0.04, 0.07 * s);
    if (lowerLead) skel.setOffset(lowerLead, 0.18 + 0.22 * heel, 0.0, 0.0);
    if (footLead) skel.setOffset(footLead, -0.10 - 0.10 * heel + 0.16 * toe, yaw * 0.09, 0.02 * s);

    if (upperTrail) skel.setOffset(upperTrail, 0.08 + 0.08 * step, -yaw * 0.03, -0.05 * s);
    if (lowerTrail) skel.setOffset(lowerTrail, 0.16 + 0.12 * step, 0.0, 0.0);
    if (footTrail) skel.setOffset(footTrail, -0.07 - 0.05 * step + 0.12 * toe, -yaw * 0.05, -0.01 * s);
  }



  function proceduralWallLean(t, side = 1, progress = 1) {
    const s = side >= 0 ? 1 : -1;
    const p = clamp01(progress);
    const b = skel.bones;
    targets?.applyWallLean?.(s, p);
    proceduralStandingBody(t, 0.85);
    if (b.hips) {
      skel.setPosOffset(b.hips, 0.006 * s * p, -0.018, 0.0);
      skel.setOffset(b.hips, 0.016, 0.03 * s, 0.07 * s * p);
    }
    if (b.chest) skel.setOffset(b.chest, 0.020, 0.07 * s, 0.07 * s * p);
    if (b.neck) skel.setOffset(b.neck, 0.0, 0.10 * s, 0.03 * s);
    if (b.head) skel.setOffset(b.head, -0.006, 0.18 * s, 0.05 * s);
    if (s > 0) {
      if (b.rUpperArm) skel.setOffset(b.rUpperArm, 0.10, -0.05, -0.82);
      if (b.rLowerArm) skel.setOffset(b.rLowerArm, -0.70, 0.0, -0.10);
      if (b.rHand) skel.setOffset(b.rHand, 0.20, -0.10, -0.04);
    } else {
      if (b.lUpperArm) skel.setOffset(b.lUpperArm, 0.10, 0.05, 0.82);
      if (b.lLowerArm) skel.setOffset(b.lLowerArm, -0.70, 0.0, 0.10);
      if (b.lHand) skel.setOffset(b.lHand, 0.20, 0.10, 0.04);
    }
  }

  function proceduralSitRest(t, progress = 0.5) {
    const p = clamp01(progress);
    targets?.applySitRest?.(p);
    if (p < 0.35) {
      const k = smooth01(p / 0.35);
      AvatarPoseLibrary.support(skel, k);
      const b = skel.bones;
      if (b.spine) skel.setOffset(b.spine, 0.20 * k, 0, 0);
      if (b.chest) skel.setOffset(b.chest, 0.12 * k, 0, 0);
    } else if (p < 0.78) {
      AvatarPoseLibrary.cross_leg(skel, 1.0);
      const b = skel.bones;
      const tiny = Math.sin(t * 1.2) * 0.004;
      if (b.head) skel.setOffset(b.head, -0.03 + tiny, 0.03, 0.0);
      if (b.chest) skel.setOffset(b.chest, 0.10 + tiny * 0.4, 0.004, 0.0);
    } else {
      const k = smooth01((p - 0.78) / 0.22);
      AvatarPoseLibrary.cross_leg(skel, 1.0 - k);
      AvatarPoseLibrary.support(skel, k * 0.7);
      proceduralStandingBody(t, k);
    }
  }

  function update(dt, context = {}) {
    if (!state.enabled || !state.heavyMode || !skel?.ready || !skel.enabled) return;
    dt = Math.min(dt, 0.05);
    state.time += dt;
    if (context.locomotion) setLocomotion(context.locomotion);

    const t = state.time;
    const t0 = state.seatedHold;
    const t1 = t0 + state.supportBlend;
    const t2 = t1 + state.riseBlend;

    if (t < t0) {
      state.phase = "startup_seated";
      state.debug.phase = state.phase;
      const tiny = Math.sin(t * 0.8) * 0.004;
      targets?.applySeatedCompact?.();
      AvatarPoseLibrary.cross_leg(skel, 1.0);
      const b = skel.bones;
      if (b.head) skel.setOffset(b.head, -0.03 + tiny * 0.2, 0.04, 0);
      if (b.chest) skel.setOffset(b.chest, 0.10 + tiny * 0.3, 0.005, 0);
      ik?.update(dt, { mode: state.phase, targets: targets?.state, time: t });
      applyConstraints();
      return;
    }

    if (t < t1) {
      state.phase = "startup_support";
      state.debug.phase = state.phase;
      const k = smooth01((t - t0) / state.supportBlend);
      targets?.applyPrepareStand?.(k * 0.58);
      targets?.blendTo?.({ supportWeight: 1.0, seatedWeight: 1.0 - k * 0.65 });
      AvatarPoseLibrary.cross_leg(skel, 1.0 - k);
      AvatarPoseLibrary.support(skel, k);
      ik?.update(dt, { mode: state.phase, targets: targets?.state, time: t });
      applyConstraints();
      return;
    }

    if (t < t2) {
      state.phase = "startup_rise";
      state.debug.phase = state.phase;
      const k = smooth01((t - t1) / state.riseBlend);
      targets?.applyPrepareStand?.(k);
      targets?.blendTo?.({ standWeight: k, supportWeight: 1.0 - k * 0.8 });
      AvatarPoseLibrary.support(skel, 1.0 - k);
      proceduralStandingBody(t, k);
      const b = skel.bones;
      if (b.spine) skel.setOffset(b.spine, 0.22 * (1.0 - k), 0, 0);
      if (b.chest) skel.setOffset(b.chest, 0.13 * (1.0 - k), 0, 0);
      if (b.head) skel.setOffset(b.head, -0.015 * (1.0 - k), 0, 0);
      ik?.update(dt, { mode: state.phase, targets: targets?.state, time: t });
      applyConstraints();
      return;
    }

    const loco = state.locomotion || {};
    if (loco.moving) {
      state.phase = "walk";
      state.debug.phase = state.phase;
      proceduralWalk(t, loco.dir ?? 1, loco.speed ?? 0.8);
    } else {
      const action = loco.action || "idle";
      const p = clamp01(loco.actionProgress ?? 0);
      if (action === "turn") {
        state.phase = "turn_in_place";
        state.debug.phase = state.phase;
        proceduralTurnInPlace(t, loco.dir ?? 1, p);
      } else if (action === "turn_move") {
        state.phase = "turn_profile";
        state.debug.phase = state.phase;
        proceduralTurnToProfile(t, loco.dir ?? 1, p);
      } else if (action === "turn_wall") {
        state.phase = "turn_wall";
        state.debug.phase = state.phase;
        proceduralTurnToWall(t, loco.edgeSide ?? loco.dir ?? 1, p);
      } else if (action === "lean") {
        state.phase = "wall_lean";
        state.debug.phase = state.phase;
        proceduralWallLean(t, loco.edgeSide ?? loco.dir ?? 1, Math.sin(p * Math.PI));
      } else if (action === "sit") {
        state.phase = "sit_rest";
        state.debug.phase = state.phase;
        proceduralSitRest(t, Math.sin(p * Math.PI));
      } else if (action === "observe") {
        state.phase = "idle_observe";
        state.debug.phase = state.phase;
        const side = Math.sin(p * Math.PI * 2.0) >= 0 ? 1 : -1;
        targets?.applyIdleObserve?.(side);
        proceduralObserve(t, side, 1.0);
      } else {
        const local = (t - t2) % 13.5;
        if (local < 6.4) {
          state.phase = "idle_relaxed";
          state.debug.phase = state.phase;
          targets?.applyStandRelaxed?.();
          proceduralStandingBody(t, 1.0);
        } else if (local < 9.7) {
          state.phase = "idle_observe";
          state.debug.phase = state.phase;
          const side = Math.sin((t - t2) * 0.16) >= 0 ? 1 : -1;
          targets?.applyIdleObserve?.(side);
          proceduralObserve(t, side, 1.0);
        } else {
          state.phase = "micro_rebalance";
          state.debug.phase = state.phase;
          const side = Math.sin((t - t2) * 0.24) >= 0 ? 1 : -1;
          targets?.applyMicroRebalance?.(side);
          proceduralRebalance(t, side, 1.0);
        }
      }
    }

    ik?.update(dt, { mode: state.phase, targets: targets?.state, time: t });
    applyConstraints();
  }

  return {
    update,
    restartIntro,
    setEnabled,
    setHeavyMode,
    setLocomotion,
    get ready() { return state.ready; },
    get enabled() { return state.enabled; },
    state,
    debug: state.debug,
  };
}