import {
  applyRelaxPose,
  applyCrossLegPose,
  applySupportPose,
  applyIdlePose,
} from "./avatar_pose_library.mjs";

/**
 * Secuencia modular de arranque + idle.
 * Ahora usa la librería de poses maestras en vez de tenerlas embebidas aquí.
 */

export function createAvatarIntroSequence(skel, ik = null) {
  const state = {
    t: 0,
    startupMode: true,
    sitHold: 14.0,
    supportBlend: 2.2,
    riseBlend: 3.4,
  };

  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const easeInOut = (v) => {
    v = clamp01(v);
    return v < 0.5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2;
  };

  function update(dt) {
    if (!skel.ready || !skel.enabled) return;
    dt = Math.min(dt, 0.05);
    state.t += dt;

    const t = state.t;
    const t0 = state.sitHold;
    const t1 = t0 + state.supportBlend;
    const t2 = t1 + state.riseBlend;

    if (state.startupMode) {
      if (t < t0) {
        applyCrossLegPose(skel, 1.0);
        const b = skel.bones;
        const tiny = Math.sin(t * 1.0) * 0.008;
        skel.setOffset(b.head, -0.04 + tiny * 0.3, 0.06, 0);
        skel.setOffset(b.chest, 0.12 + tiny * 0.5, 0, 0);

        if (ik) ik.update(dt, { mode: "seated", seatedWeight: 1.0, standingWeight: 0.0 });
        return;
      }

      if (t < t1) {
        const k = easeInOut((t - t0) / state.supportBlend);
        applyCrossLegPose(skel, 1.0 - k);
        applySupportPose(skel, k);

        if (ik) ik.update(dt, { mode: "seated", seatedWeight: 1.0, standingWeight: 0.0 });
        return;
      }

      if (t < t2) {
        const k = easeInOut((t - t1) / state.riseBlend);
        applySupportPose(skel, 1.0 - k);
        applyRelaxPose(skel, 1.0);

        const b = skel.bones;
        skel.setOffset(b.spine, 0.30 * (1.0 - k), 0, 0);
        skel.setOffset(b.chest, 0.18 * (1.0 - k), 0, 0);
        skel.setOffset(b.head, -0.03 * (1.0 - k), 0, 0);

        if (ik) ik.update(dt, { mode: "idle", seatedWeight: 0.0, standingWeight: k });
        return;
      }

      state.startupMode = false;
    }

    applyIdlePose(skel, state.t);
    if (ik) ik.update(dt, { mode: "idle", seatedWeight: 0.0, standingWeight: 1.0 });
  }

  function restart() {
    state.t = 0;
    state.startupMode = true;
  }

  return {
    update,
    restart,
  };
}
