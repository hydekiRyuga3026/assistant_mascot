from __future__ import annotations

import json
import time


class AvatarPatrolMixin:
    def _safe_patrol_x_bounds(self):
        _, full, _ = self._get_screen_geometries()
        margin = max(6, int(self._patrol_margin_px))
        min_x = int(full.left() + margin)
        max_x = int(full.right() - self.width() - margin)
        if max_x <= min_x:
            max_x = min_x + 8
        return min_x, max_x

    def _current_anchor_y(self) -> int:
        _, full, available = self._get_screen_geometries()
        taskbar_h = self._taskbar_height_guess(full, available)
        overlap = self._current_overlap(taskbar_h)
        top = self._guided_taskbar_top if self._guided_taskbar_top is not None else self._detected_taskbar_top
        if not top:
            top = int(full.bottom() - taskbar_h + 1) if taskbar_h > 0 else int(available.bottom())
        y = int(top - self.height() + overlap + self._window_nudge_y)
        y = max(full.top() + 2, min(y, full.bottom() - self.height() + 260))
        return y

    def _move_patrol_window(self, new_x: int):
        _, full, _ = self._get_screen_geometries()
        x = max(full.left() + 6, min(int(new_x), full.right() - self.width() - 4))
        y = self._current_anchor_y() if self._taskbar_anchor else self.y()
        self.move(x, y)

    def _push_locomotion_state(self, moving: bool, action: str = "idle", progress: float = 0.0, dir_override: int | None = None, edge_side: int | None = None, speed_override: float | None = None):
        now = time.time()
        if now - self._patrol_last_push < 0.06 and moving:
            return
        self._patrol_last_push = now
        dir_value = int(self._patrol_dir if dir_override is None else dir_override)
        edge_value = int(dir_value if edge_side is None else edge_side)
        payload = {
            "moving": bool(moving),
            "dir": dir_value,
            "speed": float(speed_override if speed_override is not None else (0.24 if moving else 0.0)),
            "action": str(action),
            "actionProgress": max(0.0, min(1.0, float(progress))),
            "edgeSide": edge_value,
        }
        js = f"window.desktopAvatarApp && window.desktopAvatarApp.setLocomotionState && window.desktopAvatarApp.setLocomotionState({json.dumps(payload, ensure_ascii=False)});"
        self.run_js(js)

    def _choose_patrol_action(self):
        action = self._patrol_cycle[self._patrol_cycle_index % len(self._patrol_cycle)]
        self._patrol_cycle_index += 1
        return action

    def _patrol_action_duration(self, action: str) -> float:
        return {"observe": 4.6, "turn": 4.2, "lean": 5.8, "sit": 7.4, "turn_move": 1.45, "turn_wall": 2.05}.get(action, 3.8)

    def _start_patrol_sequence(self, items: list[tuple[str, float, int, int]]):
        self._patrol_sequence = list(items)
        self._patrol_sequence_item = None
        self._patrol_action = "none"
        self._patrol_action_until = 0.0
        self._patrol_action_started = 0.0

    def _advance_patrol_sequence(self, now: float):
        if not self._patrol_sequence:
            self._patrol_sequence_item = None
            self._patrol_action = "none"
            self._patrol_action_until = 0.0
            self._patrol_action_started = 0.0
            return False
        action, duration, action_dir, edge_side = self._patrol_sequence.pop(0)
        self._patrol_sequence_item = (action, duration, action_dir, edge_side)
        self._patrol_action = action
        self._patrol_action_started = now
        self._patrol_action_until = now + max(0.001, float(duration))
        self._push_locomotion_state(moving=False, action=action, progress=0.0, dir_override=action_dir, edge_side=edge_side)
        return True

    def _update_patrol_sequence(self, now: float, x: int):
        if self._patrol_sequence_item is None:
            if not self._advance_patrol_sequence(now):
                return False
        action, duration, action_dir, edge_side = self._patrol_sequence_item
        if now >= self._patrol_action_until:
            if not self._advance_patrol_sequence(now):
                self._patrol_pause_until = now + 0.35
                self._move_patrol_window(x)
                return False
            action, duration, action_dir, edge_side = self._patrol_sequence_item
        duration = max(0.001, float(duration))
        progress = max(0.0, min(1.0, (now - self._patrol_action_started) / duration))
        self._push_locomotion_state(moving=False, action=action, progress=progress, dir_override=action_dir, edge_side=edge_side)
        self._move_patrol_window(x)
        if action == "turn_move" and progress >= 0.92:
            self._patrol_dir = int(action_dir)
        return True

    def _patrol_tick(self):
        if not self._is_ready or not self._patrol_enabled:
            return
        now = time.time()
        if now < self._patrol_boot_until:
            self._push_locomotion_state(moving=False, action="intro", progress=0.0)
            return
        min_x, max_x = self._safe_patrol_x_bounds()
        x = self.x()
        if self._patrol_sequence_item is not None or self._patrol_sequence:
            if self._update_patrol_sequence(now, x):
                return
        if now < self._patrol_pause_until:
            self._push_locomotion_state(moving=False, action="idle", progress=0.0)
            self._move_patrol_window(x)
            return
        new_x = x + self._patrol_dir * self._patrol_speed_px
        hit = False
        if new_x <= min_x:
            new_x = min_x
            hit = True
        elif new_x >= max_x:
            new_x = max_x
            hit = True
        self._move_patrol_window(new_x)
        if hit:
            wall_dir = int(self._patrol_dir)
            next_dir = -wall_dir
            action = self._choose_patrol_action()
            sequence = [("turn_wall", self._patrol_action_duration("turn_wall"), wall_dir, wall_dir), (action, self._patrol_action_duration(action), wall_dir, wall_dir), ("turn_move", self._patrol_action_duration("turn_move"), next_dir, wall_dir)]
            self._start_patrol_sequence(sequence)
            self._save_persisted_floor()
        else:
            self._patrol_action = "none"
            self._patrol_action_until = 0.0
            self._push_locomotion_state(moving=True, action="walk", progress=0.0)

    def _start_patrol_now(self):
        self._patrol_enabled = True
        self._patrol_sequence = []
        self._patrol_sequence_item = None
        self._patrol_action = "none"
        self._patrol_action_until = 0.0
        self._patrol_action_started = 0.0
        self._patrol_pause_until = time.time() + 0.15
        self._save_persisted_floor()

    def _stop_patrol_now(self):
        self._patrol_enabled = False
        self._patrol_sequence = []
        self._patrol_sequence_item = None
        self._patrol_action = "none"
        self._patrol_action_until = 0.0
        self._patrol_action_started = 0.0
        self._push_locomotion_state(moving=False, action="idle", progress=0.0)
        self._save_persisted_floor()

    def _keep_topmost(self):
        if not self._is_ready:
            return
        if self._taskbar_anchor:
            if self._patrol_enabled:
                if self._manual_hold_active() and self._guided_taskbar_top is not None:
                    self._detected_taskbar_top = int(self._guided_taskbar_top)
                else:
                    _, full, available = self._get_screen_geometries()
                    taskbar_h = self._taskbar_height_guess(full, available)
                    if taskbar_h > 0:
                        self._detected_taskbar_top = int(full.bottom() - taskbar_h + 1)
                self._move_patrol_window(self.x())
            elif self._manual_hold_active():
                self._place_from_guided() or self._place_bottom_right(); self._save_persisted_floor()
            else:
                self._apply_visual_anchor() or self._place_bottom_right()
        self.show()

    def _vision_tick(self):
        if not self._is_ready or not self._taskbar_anchor:
            return
        if self._auto_sample_enabled or self._manual_hold_active():
            return
        self._apply_visual_anchor()
