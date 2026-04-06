from __future__ import annotations

import json
import os
import time

from PyQt6.QtCore import QTimer
from PyQt6.QtGui import QCursor

from qt_ipc import STATE_PATH, READY_PATH, SESSION_ID
from .constants import BASE_URL, RUNTIME_VERSION_EXPECTED


class AvatarBootstrapMixin:
    def _phase_progress(self, phase: str) -> int:
        mapping = {
            "boot": 5,
            "window-created": 12,
            "web-loading": 24,
            "web-loaded": 42,
            "runtime-wait": 64,
            "runtime-ready": 88,
            "visible": 96,
            "ready": 100,
            "timeout-visible": 96,
            "load-error": 96,
        }
        return int(mapping.get(str(phase or "boot"), 12))

    def _write_boot_state(self, phase: str, extra: dict | None = None):
        self._debug_phase = str(phase)
        payload = {
            "phase": self._debug_phase,
            "progress": self._phase_progress(self._debug_phase),
            "runtime_ready": bool(self._runtime_ready),
            "visual_ready": bool(getattr(self, "_visual_ready", False)),
            "full_ready": bool(getattr(self, "_full_ready", False)),
            "runtime_version": self._runtime_version,
            "runtime_expected": RUNTIME_VERSION_EXPECTED,
            "web_loaded": bool(self._web_loaded),
            "url": getattr(self, "_current_url", BASE_URL),
            "error": self._load_error,
            "mouse_follow_enabled": bool(self._mouse_follow_enabled),
            "turn_steps_45": self._debug_turn_steps_45,
            "turn_is_rotating": self._debug_turn_is_rotating,
            "pid": int(getattr(self, "_pid", os.getpid())),
            "desktop_visible": bool(self.isVisible()),
            "model_loaded": bool(getattr(self, "_model_loaded", False)),
            "session_id": SESSION_ID,
            "timestamp": time.time(),
        }
        if extra:
            payload.update(extra)
        try:
            STATE_PATH.write_text(json.dumps(payload), encoding="utf-8")
        except Exception:
            pass

    def _mouse_follow_tick(self):
        if not self._mouse_follow_enabled or not self._is_ready:
            return
        try:
            pos = QCursor.pos()
        except Exception:
            return
        center = self.frameGeometry().center()
        dx = float(pos.x() - center.x())
        dy = float(pos.y() - center.y())
        _, full, _ = self._get_screen_geometries()
        span_x = max(240.0, float(full.width()) * 0.42)
        span_y = max(180.0, float(full.height()) * 0.32)
        yaw = max(-1.0, min(1.0, dx / span_x))
        pitch = max(-1.0, min(1.0, dy / span_y))
        self.run_js(
            f"window.desktopAvatarApp && window.desktopAvatarApp.setHeadLookTarget && "
            f"window.desktopAvatarApp.setHeadLookTarget({yaw:.4f}, {pitch:.4f});"
        )

    def _on_web_loaded(self, ok: bool):
        self._web_loaded = bool(ok)
        self.setWindowOpacity(1.0)
        self._write_boot_state("window-created", {"desktop_visible": True})
        self.show()
        self.raise_()
        self.activateWindow()
        if not ok:
            self._load_error = "web-load-failed"
            self._runtime_ready = False
            self._model_loaded = False
            self._write_boot_state("load-error", {"model_loaded": False, "desktop_visible": True})
            return
        self._runtime_ready = False
        self._visual_ready = False
        self._full_ready = False
        self._write_boot_state("web-loaded", {"desktop_visible": True, "pid": int(getattr(self, "_pid", os.getpid()))})
        self._runtime_ready_deadline = time.time() + 25.0
        QTimer.singleShot(350, self._wait_for_runtime_ready)

    def _wait_for_runtime_ready(self):
        def _consume(payload):
            info = None
            if isinstance(payload, str):
                raw = payload.strip()
                if raw and raw not in ("undefined", "null"):
                    try:
                        info = json.loads(raw)
                    except Exception:
                        info = {"error": f"qt-json-decode:{raw[:220]}"}
            elif isinstance(payload, dict):
                info = payload
            if not isinstance(info, dict):
                info = {}

            model_loaded = bool(info.get("modelLoaded", False))
            visual_ready = bool(info.get("visualReady", False) or info.get("readyVisual", False) or info.get("ready", False) or info.get("fullReady", False))
            runtime_ready = bool(info.get("runtimeReady", False) or info.get("ready", False) or info.get("fullReady", False))
            full_ready = bool(info.get("fullReady", False) or info.get("ready", False))
            version = str(info.get("version") or info.get("runtimeVersion") or "desconocido")
            error_text = str(info.get("error") or info.get("moduleError") or info.get("webglError") or info.get("lastError") or info.get("lastRejection") or "")
            phase = str(info.get("phase") or "runtime-wait")
            renderer = str(info.get("renderer") or "")
            webgl = str(info.get("webgl") or "")

            self._runtime_version = version
            self._model_loaded = bool(model_loaded)
            self._visual_ready = bool(visual_ready and self._model_loaded)
            self._runtime_ready = bool(runtime_ready and self._model_loaded)
            self._full_ready = bool(full_ready and self._model_loaded)
            if error_text:
                self._load_error = error_text[:500]

            ready_now = self._model_loaded and (self._visual_ready or self._runtime_ready or self._full_ready)
            if ready_now:
                final_phase = "ready" if self._full_ready else ("runtime-ready" if self._runtime_ready else "visible")
                self._write_boot_state(final_phase, {
                    "model_loaded": True,
                    "visual_ready": self._visual_ready,
                    "runtime_ready": self._runtime_ready,
                    "full_ready": self._full_ready,
                    "runtime_version": self._runtime_version,
                    "renderer": renderer,
                    "webgl": webgl,
                    "js_console": f"probe-phase:{phase}",
                })
                self._mark_ready_and_show()
                return

            self._write_boot_state("runtime-wait", {
                "model_loaded": self._model_loaded,
                "visual_ready": self._visual_ready,
                "runtime_ready": self._runtime_ready,
                "full_ready": self._full_ready,
                "runtime_version": self._runtime_version,
                "renderer": renderer,
                "webgl": webgl,
                "js_console": f"probe-phase:{phase}",
            })
            if time.time() < self._runtime_ready_deadline:
                QTimer.singleShot(300, self._wait_for_runtime_ready)
            else:
                self._runtime_ready = False
                self._visual_ready = False
                self._full_ready = False
                self._load_error = self._load_error or ("model-not-loaded" if not self._model_loaded else "runtime-timeout")
                self._write_boot_state("load-error", {
                    "model_loaded": self._model_loaded,
                    "visual_ready": False,
                    "runtime_ready": False,
                    "full_ready": False,
                    "runtime_version": self._runtime_version,
                    "renderer": renderer,
                    "webgl": webgl,
                })

        probe_js = """(() => {
            try {
                const app = window.desktopAvatarApp;
                const diag = window.__avatarBootDiagnostics || {};
                const info = (app && typeof app.getRuntimeInfo === 'function') ? app.getRuntimeInfo() : null;
                const payload = {
                    ready: !!(info && info.ready),
                    visualReady: !!(info && (info.visualReady || info.ready)),
                    runtimeReady: !!(info && (info.runtimeReady || info.ready)),
                    fullReady: !!(info && (info.fullReady || info.ready)),
                    version: (info && info.version) || diag.version || 'desconocido',
                    error: (info && info.error) || diag.moduleError || diag.webglError || diag.lastError || diag.lastRejection || '',
                    renderer: (info && info.renderer) || diag.renderer || '',
                    webgl: (info && info.webgl) || diag.webgl || '',
                    modelLoaded: !!((info && info.modelLoaded) || diag.modelLoaded || window.__avatarModelLoaded__ || false),
                    phase: (info && info.phase) || diag.phase || '',
                    hasApp: !!app,
                    hasGetRuntimeInfo: !!(app && typeof app.getRuntimeInfo === 'function')
                };
                return JSON.stringify(payload);
            } catch (err) {
                return JSON.stringify({
                    ready: false,
                    visualReady: false,
                    runtimeReady: false,
                    fullReady: false,
                    version: 'desconocido',
                    error: 'qt-runtime-probe:' + String(err && (err.stack || err.message) || err),
                    modelLoaded: false,
                    phase: 'qt-probe-exception'
                });
            }
        })();"""
        self.run_js(probe_js, _consume)

    def _mark_ready_and_show(self, force: bool = False):
        if self._is_ready:
            return
        if not force and (not getattr(self, "_model_loaded", False) or not (getattr(self, "_visual_ready", False) or getattr(self, "_runtime_ready", False) or getattr(self, "_full_ready", False))):
            return
        self._is_ready = True
        final_phase = "ready" if getattr(self, "_full_ready", False) else ("runtime-ready" if getattr(self, "_runtime_ready", False) else "visible")
        if force and not (getattr(self, "_visual_ready", False) or getattr(self, "_runtime_ready", False) or getattr(self, "_full_ready", False)):
            final_phase = "visible"
        self._write_boot_state(final_phase, {"desktop_visible": True, "pid": int(getattr(self, "_pid", os.getpid())), "model_loaded": bool(getattr(self, "_model_loaded", False)), "visual_ready": bool(getattr(self, "_visual_ready", False)), "runtime_ready": bool(getattr(self, "_runtime_ready", False)), "full_ready": bool(getattr(self, "_full_ready", False))})
        try:
            READY_PATH.write_text("ready", encoding="utf-8")
        except Exception:
            pass
        self.show()
        if not (self._manual_hold_active() and self._place_from_guided()):
            self._reanchor_to_taskbar(use_visual=True)
        self._patrol_boot_until = time.time() + 10.0
        self._patrol_pause_until = self._patrol_boot_until
        self._patrol_enabled = bool(self._patrol_auto_enabled)
        self._push_locomotion_state(moving=False, action="intro", progress=0.0)
