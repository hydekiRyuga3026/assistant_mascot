from __future__ import annotations

import json
import time

from PyQt6.QtWidgets import QApplication

from .constants import PERSIST_PATH


class AvatarAnchorMixin:
    def _get_screen_geometries(self):
        screen = self.screen() or QApplication.primaryScreen()
        full = screen.geometry()
        available = screen.availableGeometry()
        return screen, full, available

    def _taskbar_height_guess(self, full, available) -> int:
        _top, _bottom, h, _src = self._vision._system_taskbar_info(full, available)
        return h

    def _manual_hold_active(self) -> bool:
        return self._guided_taskbar_top is not None and time.time() < self._manual_floor_hold_until

    def _load_persisted_floor(self):
        try:
            if not PERSIST_PATH.exists():
                return
            data = json.loads(PERSIST_PATH.read_text(encoding="utf-8"))
        except Exception:
            return
        for key in ("window_nudge_x", "window_nudge_y", "taskbar_overlap_px", "detected_taskbar_top"):
            try:
                setattr(self, f"_{key}", int(data.get(key, getattr(self, f'_{key}'))))
            except Exception:
                pass
        try:
            guided = data.get("guided_taskbar_top")
            self._guided_taskbar_top = int(guided) if guided is not None else None
        except Exception:
            self._guided_taskbar_top = None
        self._floor_origin = str(data.get("floor_origin", self._floor_origin))
        self._anchor_mode = str(data.get("anchor_mode", self._anchor_mode))
        self._patrol_auto_enabled = bool(data.get("patrol_auto_enabled", self._patrol_auto_enabled))
        self._patrol_enabled = bool(data.get("patrol_enabled", self._patrol_enabled)) if self._patrol_auto_enabled else False
        if self._guided_taskbar_top is not None:
            self._manual_floor_hold_until = time.time() + 365 * 24 * 3600

    def _save_persisted_floor(self):
        payload = {
            "window_nudge_x": int(self._window_nudge_x),
            "window_nudge_y": int(self._window_nudge_y),
            "taskbar_overlap_px": int(self._taskbar_overlap_px),
            "guided_taskbar_top": int(self._guided_taskbar_top) if self._guided_taskbar_top is not None else None,
            "detected_taskbar_top": int(self._detected_taskbar_top),
            "floor_origin": str(self._floor_origin),
            "anchor_mode": str(self._anchor_mode),
            "patrol_auto_enabled": bool(self._patrol_auto_enabled),
            "patrol_enabled": bool(self._patrol_enabled),
            "saved_at": time.time(),
        }
        try:
            PERSIST_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass

    def _clear_persisted_floor(self):
        try:
            PERSIST_PATH.unlink(missing_ok=True)
        except Exception:
            pass

    def _place_from_guided(self):
        if self._guided_taskbar_top is None:
            return False
        _, full, available = self._get_screen_geometries()
        taskbar_h = self._taskbar_height_guess(full, available)
        x = full.right() - self.width() - 18 + self._window_nudge_x
        overlap = self._current_overlap(taskbar_h)
        y = int(self._guided_taskbar_top - self.height() + overlap)
        x = max(full.left() + 6, min(x, full.right() - self.width() - 4))
        y = max(full.top() + 2, min(y, full.bottom() - self.height() + 260))
        self._detected_taskbar_top = int(self._guided_taskbar_top)
        self._floor_origin = "manual guiado"
        self._anchor_mode = "manual-floor"
        self.move(x, y)
        self._save_persisted_floor()
        return True

    def _place_bottom_right(self):
        _, full, available = self._get_screen_geometries()
        taskbar_h = self._taskbar_height_guess(full, available)
        x = full.right() - self.width() - 18 + self._window_nudge_x
        if self._taskbar_anchor and taskbar_h > 0:
            overlap = max(8, min(28, int(taskbar_h * 0.16) + self._taskbar_overlap_px))
            taskbar_top = full.bottom() - taskbar_h + 1
            y = taskbar_top - self.height() + overlap + self._window_nudge_y
        else:
            y = available.bottom() - self.height() + 8 + self._window_nudge_y
        x = max(full.left() + 6, min(x, full.right() - self.width() - 4))
        y = max(full.top() + 2, min(y, full.bottom() - self.height() + 260))
        self.move(x, y)
        if self._guided_taskbar_top is not None:
            self._save_persisted_floor()

    def _current_overlap(self, taskbar_h: int) -> int:
        return max(8, min(28, int(taskbar_h * 0.16) + self._taskbar_overlap_px))

    def _learn_guided_floor_from_position(self, taskbar_h: int | None = None):
        if taskbar_h is None or taskbar_h <= 0:
            _, full, available = self._get_screen_geometries()
            taskbar_h = self._taskbar_height_guess(full, available)
        overlap = self._current_overlap(taskbar_h)
        self._guided_taskbar_top = int(self.y() + self.height() - overlap)

    def _blend_taskbar_top(self, detected_top: int, taskbar_h: int) -> int:
        top = int(detected_top)
        if self._guided_taskbar_top is not None:
            guide = int(self._guided_taskbar_top)
            top = int(round(top * 0.55 + guide * 0.45))
            top = max(guide - 18, min(top, guide + 18))
        return top

    def _apply_visual_anchor(self, aggressive: bool = False):
        if self._manual_hold_active():
            return self._place_from_guided()
        screen, full, available = self._get_screen_geometries()
        result = self._vision.analyze(screen, full, available, self.width(), self.height())
        if result is None:
            self._vision_backend = "off"
            self._comfyui_active = False
            self._anchor_mode = "taskbar"
            self._vision_floor_confidence = 0.0
            _, full2, available2 = self._get_screen_geometries()
            self._detected_taskbar_top = int(full2.bottom() - self._taskbar_height_guess(full2, available2) + 1)
            self._floor_origin = "sistema"
            self._place_bottom_right()
            return False
        self._vision_backend = result.backend
        self._comfyui_active = result.comfyui_active
        self._anchor_mode = "vision"
        self._vision_floor_confidence = max(0.0, min(1.0, 1.0 - min(1.0, result.score / 40.0)))
        taskbar_top = self._blend_taskbar_top(result.taskbar_top, result.taskbar_h)
        self._detected_taskbar_top = int(taskbar_top)
        self._floor_origin = str(getattr(result, "floor_origin", "visual refinado"))
        extra = 0 if aggressive else self._window_nudge_y
        x = int(result.x + self._window_nudge_x)
        y = int(taskbar_top - self.height() + self._current_overlap(result.taskbar_h) + extra)
        safe_max_y = taskbar_top - self.height() + 42
        safe_min_y = taskbar_top - self.height() - 10
        x = max(full.left() + 6, min(x, full.right() - self.width() - 4))
        y = max(full.top() + 2, min(max(y, safe_min_y), safe_max_y))
        self.move(x, y)
        self._save_persisted_floor()
        return True

    def _batch_sample_anchor(self, samples: int = 4):
        screen, full, available = self._get_screen_geometries()
        results = []
        comfy_seen = False
        total = max(3, min(samples, 4))
        for i in range(total):
            QApplication.processEvents()
            time.sleep(0.06 if i else 0.02)
            result = self._vision.analyze(screen, full, available, self.width(), self.height())
            if result is None:
                continue
            comfy_seen = comfy_seen or bool(result.comfyui_active)
            if result.comfyui_active:
                continue
            results.append(result)
        if comfy_seen:
            self._comfyui_active = True
        if not results:
            self._anchor_mode = "taskbar-fallback"
            self._vision_backend = self._vision.last_backend or "off"
            self._place_bottom_right()
            self._sample_status = "fallback geométrico" if not comfy_seen else "pausado por ComfyUI"
            self._vision_floor_confidence = 0.0
            _, full2, available2 = self._get_screen_geometries()
            self._detected_taskbar_top = int(full2.bottom() - self._taskbar_height_guess(full2, available2) + 1)
            self._floor_origin = "sistema"
            if comfy_seen and self._auto_sample_enabled:
                self._disable_auto_sample("pausado por ComfyUI")
            return False
        xs = sorted(int(r.x) for r in results)
        taskbar_tops = sorted(int(r.taskbar_top) for r in results)
        mid = len(results) // 2
        x = xs[mid]
        median_top = self._blend_taskbar_top(taskbar_tops[mid], results[mid].taskbar_h if results else 0)
        sample = sorted(results, key=lambda r: abs(r.taskbar_top - taskbar_tops[mid]))[0]
        y = median_top - self.height() + self._current_overlap(sample.taskbar_h)
        self._vision_backend = sample.backend
        self._comfyui_active = sample.comfyui_active
        self._anchor_mode = f"samples x{len(results)}"
        self._sample_status = f"{len(results)} muestras ({sample.backend})"
        self._vision_floor_confidence = max(0.0, min(1.0, 1.0 - min(1.0, sample.score / 40.0)))
        self._detected_taskbar_top = int(median_top)
        self._floor_origin = str(getattr(sample, "floor_origin", "visual refinado"))
        safe_max_y = median_top - self.height() + 42
        safe_min_y = median_top - self.height() - 10
        x = max(full.left() + 6, min(x + self._window_nudge_x, full.right() - self.width() - 4))
        y = max(full.top() + 2, min(max(y + self._window_nudge_y, safe_min_y), safe_max_y))
        self.move(x, y)
        self._save_persisted_floor()
        return True

    def _enable_auto_sample(self):
        if self._vision.comfyui_active():
            self._disable_auto_sample("pausado por ComfyUI")
            return
        self._auto_sample_enabled = True
        self._auto_sample_label = "cada 5 min"
        self._sample_status = "auto activo"
        self._batch_sample_anchor(samples=4)
        self.auto_sample_timer.start(self._auto_sample_interval_ms)

    def _disable_auto_sample(self, label: str = "manual"):
        self._auto_sample_enabled = False
        self._auto_sample_label = label
        self.auto_sample_timer.stop()

    def _auto_sample_tick(self):
        if self._vision.comfyui_active():
            self._disable_auto_sample("pausado por ComfyUI")
            self._comfyui_active = True
            self._sample_status = "pausado por ComfyUI"
            return
        self._batch_sample_anchor(samples=4)

    def _reanchor_to_taskbar(self, use_visual: bool = False):
        self._taskbar_anchor = True
        self._window_nudge_y = 0
        self._taskbar_overlap_px = 14
        self.run_js(
            "window.desktopAvatarApp && window.desktopAvatarApp.setTaskbarMode && "
            "window.desktopAvatarApp.setTaskbarMode();"
        )
        if use_visual:
            self._apply_visual_anchor(aggressive=True) or self._place_bottom_right()
        else:
            self._place_bottom_right()
        self._save_persisted_floor()
