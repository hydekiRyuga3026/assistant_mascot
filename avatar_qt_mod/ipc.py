from __future__ import annotations

import json
import os
import time

from PyQt6.QtWidgets import QApplication

from qt_ipc import STATE_PATH, CMD_PATH, READY_PATH, SESSION_ID
from .constants import PERSIST_PATH, RUNTIME_VERSION_EXPECTED


class AvatarIpcMixin:
    def run_js(self, script: str, callback=None):
        try:
            self.web.page().runJavaScript(script, callback)
        except Exception:
            pass

    def _request_debug_state(self):
        def _consume(payload):
            if not isinstance(payload, dict):
                return
            self._debug_phase = str(payload.get("phase", self._debug_phase))
            try:
                self._debug_floor_bias = float(payload.get("floorBias", self._debug_floor_bias))
            except Exception:
                pass
            self._debug_facing_label = str(payload.get("facingLabel", self._debug_facing_label))
            tm = payload.get("turnMemory") or {}
            try:
                saves = tm.get("saves") or {}
                self._debug_turn_memory_summary = f"F:{int(saves.get('front',0))} L:{int(saves.get('left',0))} R:{int(saves.get('right',0))}"
            except Exception:
                self._debug_turn_memory_summary = "sin memoria"
            td = payload.get("turnDebug") or {}
            try:
                self._debug_turn_steps_45 = int(td.get("turnSteps45", self._debug_turn_steps_45))
            except Exception:
                pass
            self._debug_turn_is_rotating = bool(td.get("isRotating", self._debug_turn_is_rotating))
            try:
                self._debug_turn_current_deg = float(td.get("currentYawDeg", self._debug_turn_current_deg))
                self._debug_turn_target_deg = float(td.get("targetYawDeg", self._debug_turn_target_deg))
                self._debug_turn_delta_deg = float(td.get("deltaYawDeg", self._debug_turn_delta_deg))
                self._debug_turn_last_cmd_deg = float(td.get("lastCommandDeg", self._debug_turn_last_cmd_deg))
            except Exception:
                pass
            self._debug_turn_trained = bool(td.get("trained", self._debug_turn_trained))
        self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.getDebugState ? window.desktopAvatarApp.getDebugState() : null;", _consume)

    def _write_state(self):
        if not self._is_ready:
            return
        self._request_debug_state()
        geo = self.frameGeometry()
        data = {
            "x": geo.x(), "y": geo.y(), "w": geo.width(), "h": geo.height(),
            "always_on_top": self._always_on_top,
            "click_through": self._click_through,
            "ik_enabled": self._ik_enabled,
            "heavy_enabled": self._heavy_enabled,
            "taskbar_anchor": self._taskbar_anchor,
            "window_nudge_x": self._window_nudge_x,
            "window_nudge_y": self._window_nudge_y,
            "debug_phase": self._debug_phase,
            "debug_floor_bias": self._debug_floor_bias,
            "vision_backend": self._vision_backend,
            "comfyui_active": self._comfyui_active,
            "anchor_mode": self._anchor_mode,
            "sample_status": self._sample_status,
            "vision_floor_confidence": self._vision_floor_confidence,
            "detected_taskbar_top": self._detected_taskbar_top,
            "floor_origin": self._floor_origin,
            "auto_sample_enabled": self._auto_sample_enabled,
            "auto_sample_label": self._auto_sample_label,
            "persist_path": str(PERSIST_PATH),
            "persisted_floor": self._guided_taskbar_top is not None,
            "patrol_enabled": self._patrol_enabled,
            "patrol_auto_enabled": self._patrol_auto_enabled,
            "facing_label": self._debug_facing_label,
            "turn_memory_summary": self._debug_turn_memory_summary,
            "turn_steps_45": self._debug_turn_steps_45,
            "turn_is_rotating": self._debug_turn_is_rotating,
            "turn_current_deg": self._debug_turn_current_deg,
            "turn_target_deg": self._debug_turn_target_deg,
            "turn_delta_deg": self._debug_turn_delta_deg,
            "turn_last_cmd_deg": self._debug_turn_last_cmd_deg,
            "turn_trained": self._debug_turn_trained,
            "model_loaded": bool(getattr(self, "_model_loaded", False)),
            "visual_ready": bool(getattr(self, "_visual_ready", False)),
            "runtime_ready": bool(getattr(self, "_runtime_ready", False)),
            "full_ready": bool(getattr(self, "_full_ready", False)),
            "runtime_version": self._runtime_version,
            "runtime_expected": RUNTIME_VERSION_EXPECTED,
            "pid": int(getattr(self, "_pid", os.getpid())),
            "desktop_visible": bool(self.isVisible()),
            "web_loaded": bool(getattr(self, "_web_loaded", False)),
            "error": getattr(self, "_load_error", "") or "",
            "ready_flag_written": READY_PATH.exists(),
            "session_id": SESSION_ID,
        }
        try:
            STATE_PATH.write_text(json.dumps(data), encoding="utf-8")
        except Exception:
            pass

    def _process_command(self):
        if not CMD_PATH.exists():
            return
        try:
            raw = CMD_PATH.read_text(encoding="utf-8")
            CMD_PATH.unlink(missing_ok=True)
            cmd = json.loads(raw)
        except Exception:
            return
        op = cmd.get("op")
        if op == "scale_up": self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.adjustScale(1.10);")
        elif op == "scale_down": self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.adjustScale(0.90);")
        elif op == "scale_reset": self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.resetScale();")
        elif op == "floor_lower":
            self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.nudgeFloor(-0.10);")
            if self._taskbar_anchor:
                _, full, available = self._get_screen_geometries(); taskbar_h = self._taskbar_height_guess(full, available)
                if self._guided_taskbar_top is None: self._learn_guided_floor_from_position(taskbar_h)
                self._window_nudge_y += 24; self._taskbar_overlap_px = min(self._taskbar_overlap_px + 4, 96)
                self._guided_taskbar_top = int((self._guided_taskbar_top or (full.bottom() - taskbar_h + 1)) + 24)
                self._manual_floor_hold_until = time.time() + 240; self._sample_status = "manual guiado"; self._floor_origin = "manual guiado"
                self._place_from_guided() or self._place_bottom_right(); self._save_persisted_floor()
        elif op == "floor_raise":
            self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.nudgeFloor(0.08);")
            if self._taskbar_anchor:
                _, full, available = self._get_screen_geometries(); taskbar_h = self._taskbar_height_guess(full, available)
                if self._guided_taskbar_top is None: self._learn_guided_floor_from_position(taskbar_h)
                self._window_nudge_y -= 18; self._taskbar_overlap_px = max(self._taskbar_overlap_px - 4, 4)
                self._guided_taskbar_top = int((self._guided_taskbar_top or (full.bottom() - taskbar_h + 1)) - 18)
                self._manual_floor_hold_until = time.time() + 240; self._sample_status = "manual guiado"; self._floor_origin = "manual guiado"
                self._place_from_guided() or self._place_bottom_right(); self._save_persisted_floor()
        elif op == "floor_reset":
            self._window_nudge_y = 0; self._taskbar_overlap_px = 14; self._guided_taskbar_top = None; self._manual_floor_hold_until = 0.0
            self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.resetFloor();")
            if self._taskbar_anchor: self._apply_visual_anchor(aggressive=True) or self._place_bottom_right()
            self._save_persisted_floor()
        elif op == "move_avatar":
            dx = max(-120, min(120, int(cmd.get("dx", 0) or 0))); dy = max(-120, min(120, int(cmd.get("dy", 0) or 0)))
            self._window_nudge_x += dx; self._window_nudge_y += dy
            if self._taskbar_anchor and self._guided_taskbar_top is None:
                _, full, available = self._get_screen_geometries(); self._learn_guided_floor_from_position(self._taskbar_height_guess(full, available))
            if self._taskbar_anchor and self._guided_taskbar_top is not None:
                self._guided_taskbar_top = int(self._guided_taskbar_top + dy); self._manual_floor_hold_until = time.time() + 365 * 24 * 3600
                self._sample_status = "posición manual"; self._floor_origin = "manual guiado"; self._place_from_guided() or self._place_bottom_right()
            else:
                self.move(self.x() + dx, self.y() + dy)
            self._save_persisted_floor(); self._patrol_pause_until = time.time() + 1.2
        elif op == "reset_avatar_x":
            self._window_nudge_x = -52; (self._place_from_guided() or self._place_bottom_right()) if (self._taskbar_anchor and self._guided_taskbar_top is not None) else self._place_bottom_right(); self._save_persisted_floor(); self._patrol_pause_until = time.time() + 1.2
        elif op == "save_anchor_now":
            if self._taskbar_anchor and self._guided_taskbar_top is None:
                _, full, available = self._get_screen_geometries(); self._learn_guided_floor_from_position(self._taskbar_height_guess(full, available))
            self._manual_floor_hold_until = time.time() + 365 * 24 * 3600; self._sample_status = "guardado manual"; self._floor_origin = "manual guiado" if self._guided_taskbar_top is not None else self._floor_origin; self._save_persisted_floor()
        elif op == "dock_taskbar": self._reanchor_to_taskbar(use_visual=False)
        elif op == "autofit_taskbar":
            self._reanchor_to_taskbar(use_visual=True)
            self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.autoFitToTaskbar && window.desktopAvatarApp.autoFitToTaskbar();")
        elif op == "sample_batch": self._batch_sample_anchor(samples=4)
        elif op == "reset_samples":
            self._guided_taskbar_top = None; self._manual_floor_hold_until = 0.0; self._sample_status = "reset"; self._anchor_mode = "taskbar"; self._floor_origin = "sistema"; self._vision_floor_confidence = 0.0
            self._clear_persisted_floor(); self._reanchor_to_taskbar(use_visual=False)
        elif op == "toggle_auto_sample":
            if self._auto_sample_enabled: self._disable_auto_sample("manual"); self._sample_status = "auto detenido"
            else: self._enable_auto_sample()
        elif op == "toggle_clickthrough":
            self._click_through = not self._click_through; self._apply_flags(); self.show() if self._is_ready else None
        elif op == "reload":
            self._is_ready = False; self._runtime_ready = False
            try: READY_PATH.unlink(missing_ok=True)
            except Exception: pass
            self._write_boot_state("web-loading"); self.hide(); self.web.reload()
        elif op == "close":
            self.close(); QApplication.instance().quit()
        elif op == "ik_on": self._ik_enabled = True; self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.ikOn();")
        elif op == "ik_off": self._ik_enabled = False; self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.ikOff();")
        elif op == "heavy_on": self._heavy_enabled = True; self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.heavyOn();")
        elif op == "heavy_off": self._heavy_enabled = False; self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.heavyOff();")
        elif op == "restart_intro": self._heavy_enabled = True; self.run_js("window.desktopAvatarApp && window.desktopAvatarApp.restartIntro();")
        elif op == "turn_left_45": self._patrol_pause_until = time.time() + 1.70; self.run_js('window.desktopAvatarApp && window.desktopAvatarApp.rotateYawDegrees && window.desktopAvatarApp.rotateYawDegrees(-45, "learn_auto");')
        elif op == "turn_right_45": self._patrol_pause_until = time.time() + 1.70; self.run_js('window.desktopAvatarApp && window.desktopAvatarApp.rotateYawDegrees && window.desktopAvatarApp.rotateYawDegrees(45, "learn_auto");')
        elif op == "save_turn_front": self.run_js('window.desktopAvatarApp && window.desktopAvatarApp.saveCurrentTurn && window.desktopAvatarApp.saveCurrentTurn("front");')
        elif op == "spin_trained": self._patrol_pause_until = time.time() + 2.0; self.run_js('window.desktopAvatarApp && window.desktopAvatarApp.spinIfTrained && window.desktopAvatarApp.spinIfTrained();')
        elif op == "start_patrol": self._start_patrol_now()
        elif op == "stop_patrol": self._stop_patrol_now()
        elif op == "toggle_auto_patrol":
            self._patrol_auto_enabled = not self._patrol_auto_enabled
            self._start_patrol_now() if self._patrol_auto_enabled else self._stop_patrol_now()
            self._save_persisted_floor()

    def closeEvent(self, ev):
        self._save_persisted_floor()
        for p in (STATE_PATH, READY_PATH, CMD_PATH):
            try: p.unlink(missing_ok=True)
            except Exception: pass
        super().closeEvent(ev)
