from __future__ import annotations

import math
import socket
import ctypes
from ctypes import wintypes
from dataclasses import dataclass

try:
    import cv2  # type: ignore
except Exception:  # pragma: no cover
    cv2 = None

try:
    import numpy as np  # type: ignore
except Exception:  # pragma: no cover
    np = None

try:
    import psutil  # type: ignore
except Exception:  # pragma: no cover
    psutil = None

from PyQt6.QtGui import QImage




def _win_taskbar_rect():
    try:
        ABM_GETTASKBARPOS = 0x00000005

        class RECT(ctypes.Structure):
            _fields_ = [("left", ctypes.c_long), ("top", ctypes.c_long), ("right", ctypes.c_long), ("bottom", ctypes.c_long)]

        class APPBARDATA(ctypes.Structure):
            _fields_ = [
                ("cbSize", wintypes.DWORD),
                ("hWnd", wintypes.HWND),
                ("uCallbackMessage", wintypes.UINT),
                ("uEdge", wintypes.UINT),
                ("rc", RECT),
                ("lParam", ctypes.c_long),
            ]

        abd = APPBARDATA()
        abd.cbSize = ctypes.sizeof(APPBARDATA)
        res = ctypes.windll.shell32.SHAppBarMessage(ABM_GETTASKBARPOS, ctypes.byref(abd))
        if not res:
            return None
        rc = abd.rc
        return {
            "left": int(rc.left),
            "top": int(rc.top),
            "right": int(rc.right),
            "bottom": int(rc.bottom),
            "edge": int(abd.uEdge),
        }
    except Exception:
        return None

@dataclass
class VisionAnchorResult:
    x: int
    y: int
    taskbar_h: int
    taskbar_top: int
    taskbar_bottom: int
    backend: str
    comfyui_active: bool
    score: float
    reserved_left: int
    reserved_right: int
    floor_origin: str = "fallback"


class VisualTaskbarAnalyzer:
    def __init__(self):
        self._cuda_checked = False
        self._cuda_available = False
        self._last_backend = "off"

    @property
    def last_backend(self) -> str:
        return self._last_backend

    def comfyui_active(self) -> bool:
        try:
            with socket.create_connection(("127.0.0.1", 8188), timeout=0.18):
                return True
        except Exception:
            pass

        if psutil is None:
            return False

        try:
            for proc in psutil.process_iter(["name", "cmdline"]):
                name = (proc.info.get("name") or "").lower()
                cmdline = " ".join(proc.info.get("cmdline") or []).lower()
                blob = f"{name} {cmdline}"
                if "comfyui" in blob:
                    return True
                if "main.py" in blob and "comfy" in blob:
                    return True
            return False
        except Exception:
            return False

    def cuda_available(self) -> bool:
        if self._cuda_checked:
            return self._cuda_available
        self._cuda_checked = True
        try:
            if cv2 is None:
                self._cuda_available = False
            else:
                self._cuda_available = bool(hasattr(cv2, "cuda") and cv2.cuda.getCudaEnabledDeviceCount() > 0)
        except Exception:
            self._cuda_available = False
        return self._cuda_available

    def _system_taskbar_info(self, full, available):
        rect = _win_taskbar_rect()
        if rect and rect.get("edge") == 3:
            top = int(rect["top"])
            bottom = int(rect["bottom"] - 1)
            h = max(1, bottom - top + 1)
            return top, bottom, h, "system"

        bottom_gap = max(0, full.bottom() - available.bottom())
        h = int(bottom_gap if bottom_gap > 0 else 0)
        if h <= 0:
            h = max(48, min(96, int(full.height() * 0.065)))
        top = int(full.bottom() - h + 1)
        return top, int(full.bottom()), int(h), "qt"

    def _capture_strip_image(self, screen, full, available):
        taskbar_top, taskbar_bottom, taskbar_h, source = self._system_taskbar_info(full, available)
        strip_h = int(max(taskbar_h + 18, min(84, taskbar_h + 24)))
        y = max(full.top(), taskbar_top - max(8, strip_h - taskbar_h))
        width = max(1, full.width())
        pix = screen.grabWindow(0, full.left(), y, width, strip_h)
        if pix.isNull():
            return None, taskbar_h, taskbar_top, taskbar_bottom, source

        img = pix.toImage().convertToFormat(QImage.Format.Format_RGBA8888)
        return img, taskbar_h, y, taskbar_bottom, source

    def _capture_strip_np(self, img):
        if np is None:
            return None
        w = img.width()
        h = img.height()
        ptr = img.bits()
        ptr.setsize(img.bytesPerLine() * h)
        return np.frombuffer(ptr, np.uint8).reshape((h, img.bytesPerLine() // 4, 4))[:, :w, :3].copy()

    def _edge_profile(self, gray, use_gpu: bool):
        if np is None or cv2 is None:
            return None

        if use_gpu and self.cuda_available():
            try:
                gpu = cv2.cuda_GpuMat()
                gpu.upload(gray)
                blur = cv2.cuda.createGaussianFilter(cv2.CV_8UC1, cv2.CV_8UC1, (5, 5), 0).apply(gpu)
                edges_gpu = cv2.cuda.createCannyEdgeDetector(48, 138).detect(blur)
                edges = edges_gpu.download()
                self._last_backend = "gpu:rtx"
                return edges
            except Exception:
                pass

        edges = cv2.Canny(cv2.GaussianBlur(gray, (5, 5), 0), 48, 138)
        self._last_backend = "cpu"
        return edges

    def _analyze_numpy(self, strip, strip_top, strip_bottom, full, taskbar_h, avatar_w, avatar_h, comfy, system_top):
        analysis = strip
        if strip.shape[1] > 960:
            scale = 960.0 / strip.shape[1]
            analysis = cv2.resize(strip, (960, max(1, int(strip.shape[0] * scale))), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(analysis, cv2.COLOR_RGB2GRAY)
        use_gpu = self.cuda_available() and not comfy
        edges = self._edge_profile(gray, use_gpu)
        if edges is None:
            return None

        edge_strength = edges.mean(axis=0).astype(np.float32)
        brightness = gray.mean(axis=0).astype(np.float32)
        diff = np.zeros_like(brightness)
        diff[1:] = np.abs(np.diff(brightness))
        texture = edge_strength + diff * 0.55

        kernel = max(9, min(61, int(avatar_w * 0.08) | 1))
        smooth = cv2.GaussianBlur(texture.reshape(1, -1), (kernel, 1), 0).reshape(-1)

        row_mean = gray.mean(axis=1).astype(np.float32)
        row_grad = np.zeros(gray.shape[0], dtype=np.float32)
        if gray.shape[0] > 1:
            row_grad[1:] = np.abs(np.diff(row_mean))
        if edges.ndim == 2:
            row_grad += edges.mean(axis=1).astype(np.float32) * 0.45

        guessed_top = int(system_top)
        guessed_idx = int(round((guessed_top - strip_top) / max(1.0, (strip.shape[0] - 1)) * max(1, gray.shape[0] - 1)))
        guessed_idx = max(1, min(gray.shape[0] - 2, guessed_idx))
        tol = max(5, min(18, int(taskbar_h * 0.45)))
        search_from = max(1, guessed_idx - tol)
        search_to = min(gray.shape[0] - 1, guessed_idx + tol)

        best_idx = guessed_idx
        best_score = -1e9
        below_win = max(3, min(gray.shape[0] // 3, taskbar_h))
        above_win = max(2, min(8, taskbar_h // 3 + 1))
        for i in range(search_from, search_to + 1):
            grad = float(row_grad[i])
            below = row_mean[i:min(gray.shape[0], i + below_win)]
            above = row_mean[max(0, i - above_win):i]
            below_dark = 255.0 - float(below.mean()) if below.size else 0.0
            below_std = float(below.std()) if below.size else 0.0
            above_mean = float(above.mean()) if above.size else row_mean[i]
            contrast = max(0.0, above_mean - float(row_mean[i]))
            dist = abs(i - guessed_idx)
            score = grad * 1.6 + below_dark * 0.22 + contrast * 0.30 - below_std * 0.18 - dist * 2.4
            if score > best_score:
                best_score = score
                best_idx = i

        # Keep the visual estimate close to the OS taskbar geometry to avoid locking onto browser bars.
        taskbar_top = int(strip_top + (best_idx / max(1, gray.shape[0] - 1)) * (strip.shape[0] - 1))
        taskbar_top = int(round(taskbar_top * 0.28 + guessed_top * 0.72))
        taskbar_top = max(guessed_top - max(6, taskbar_h // 5), min(taskbar_top, guessed_top + max(6, taskbar_h // 6)))
        taskbar_top = max(full.top() + avatar_h // 3, min(taskbar_top, full.bottom() - 8))
        taskbar_bottom = int(strip_bottom)

        width = gray.shape[1]
        reserved_left = max(120, min(260, int(width * 0.08)))
        reserved_right = max(210, min(360, int(width * 0.17)))
        candidate_start = reserved_left
        analysis_avatar_w = max(42, int(avatar_w * (gray.shape[1] / max(1, strip.shape[1]))))
        candidate_end = max(candidate_start + 8, width - reserved_right - analysis_avatar_w)

        best_x = max(candidate_start, min(width - analysis_avatar_w - reserved_right, int(width * 0.74) - analysis_avatar_w // 2))
        best_score = math.inf
        target_center = width * 0.77

        step = max(3, analysis_avatar_w // 18)
        for x in range(candidate_start, candidate_end + 1, step):
            win = smooth[x : x + analysis_avatar_w]
            if win.size < analysis_avatar_w:
                continue
            occ = float(win.mean())
            center = x + analysis_avatar_w * 0.5
            bias = abs(center - target_center) / max(1.0, width)
            score = occ + bias * 10.0
            if score < best_score:
                best_score = score
                best_x = x

        x_scale = strip.shape[1] / max(1, gray.shape[1])
        real_best_x = int(best_x * x_scale)
        overlap = max(12, min(20, int(taskbar_h * 0.14) + 4))
        y = taskbar_top - avatar_h + overlap
        return VisionAnchorResult(
            x=full.left() + int(real_best_x),
            y=int(y),
            taskbar_h=int(taskbar_h),
            taskbar_top=int(taskbar_top),
            taskbar_bottom=int(taskbar_bottom),
            backend=self._last_backend,
            comfyui_active=bool(comfy),
            score=float(best_score if best_score < math.inf else 0.0),
            reserved_left=int(reserved_left),
            reserved_right=int(reserved_right),
            floor_origin="visual refinado",
        )

    def _column_darkness(self, img: QImage, x: int) -> float:
        h = img.height()
        if h <= 0:
            return 255.0
        total = 0.0
        count = 0
        step_y = max(1, h // 22)
        for y in range(0, h, step_y):
            c = img.pixelColor(x, y)
            total += (c.red() + c.green() + c.blue()) / 3.0
            count += 1
        return total / max(1, count)

    def _analyze_lite(self, img: QImage, strip_top: int, strip_bottom: int, full, taskbar_h: int, avatar_w: int, avatar_h: int, comfy: bool, system_top: int):
        w = img.width()
        h = img.height()
        if w <= 2 or h <= 2:
            self._last_backend = "off"
            return None

        row_brightness = []
        row_uniformity = []
        step_x = max(2, w // 96)
        for y in range(h):
            vals = []
            for x in range(0, w, step_x):
                c = img.pixelColor(x, y)
                vals.append((c.red() + c.green() + c.blue()) / 3.0)
            mean = sum(vals) / max(1, len(vals))
            row_brightness.append(mean)
            var = sum((v - mean) ** 2 for v in vals) / max(1, len(vals))
            row_uniformity.append(var ** 0.5)

        guessed_top = int(system_top)
        guessed_idx = int(round((guessed_top - strip_top) / max(1.0, h - 1) * max(1, h - 1)))
        guessed_idx = max(1, min(h - 2, guessed_idx))
        tol = max(5, min(18, int(taskbar_h * 0.45)))
        search_from = max(1, guessed_idx - tol)
        search_to = min(h - 1, guessed_idx + tol)
        best_idx = guessed_idx
        best_score = -1e9
        below_win = max(3, min(h // 3, taskbar_h))
        for i in range(search_from, search_to + 1):
            grad = abs(row_brightness[i] - row_brightness[i - 1])
            below = row_brightness[i:min(h, i + below_win)]
            below_u = row_uniformity[i:min(h, i + below_win)]
            below_dark = 255.0 - (sum(below) / max(1, len(below))) if below else 0.0
            uniform_penalty = (sum(below_u) / max(1, len(below_u))) if below_u else 0.0
            dist = abs(i - guessed_idx)
            score = grad * 1.5 + below_dark * 0.20 - uniform_penalty * 0.16 - dist * 2.4
            if score > best_score:
                best_score = score
                best_idx = i
        taskbar_top = int(strip_top + (best_idx / max(1, h - 1)) * (h - 1))
        taskbar_top = int(round(taskbar_top * 0.25 + guessed_top * 0.75))
        taskbar_top = max(guessed_top - max(6, taskbar_h // 5), min(taskbar_top, guessed_top + max(6, taskbar_h // 6)))
        taskbar_top = max(full.top() + avatar_h // 3, min(taskbar_top, full.bottom() - 8))

        reserved_left = max(120, min(260, int(w * 0.08)))
        reserved_right = max(210, min(360, int(w * 0.17)))
        avatar_band = max(48, avatar_w)
        candidate_start = reserved_left
        candidate_end = max(candidate_start + 8, w - reserved_right - avatar_band)
        best_x = max(candidate_start, min(candidate_end, int(w * 0.76) - avatar_band // 2))
        best_score = math.inf
        target_center = w * 0.77
        step = max(6, avatar_band // 18)
        for x in range(candidate_start, candidate_end + 1, step):
            xs = [min(w - 1, x + p) for p in range(0, avatar_band, max(8, avatar_band // 8))]
            occ = sum(self._column_darkness(img, xx) for xx in xs) / max(1, len(xs))
            bias = abs((x + avatar_band * 0.5) - target_center) / max(1.0, w)
            # Prefer darker/open columns, but keep a right-side bias.
            score = (255.0 - occ) * 0.08 + bias * 10.0
            if score < best_score:
                best_score = score
                best_x = x

        overlap = max(12, min(20, int(taskbar_h * 0.14) + 4))
        y = taskbar_top - avatar_h + overlap
        self._last_backend = "lite-qt"
        return VisionAnchorResult(
            x=full.left() + int(best_x),
            y=int(y),
            taskbar_h=int(taskbar_h),
            taskbar_top=int(taskbar_top),
            taskbar_bottom=int(strip_bottom),
            backend=self._last_backend,
            comfyui_active=bool(comfy),
            score=float(best_score if best_score < math.inf else 0.0),
            reserved_left=int(reserved_left),
            reserved_right=int(reserved_right),
            floor_origin="visual refinado",
        )

    def analyze(self, screen, full, available, avatar_w: int, avatar_h: int) -> VisionAnchorResult | None:
        comfy = self.comfyui_active()
        img, taskbar_h, strip_top, strip_bottom, source = self._capture_strip_image(screen, full, available)
        system_top = int(strip_bottom - taskbar_h + 1)
        if img is None:
            self._last_backend = "off"
            return VisionAnchorResult(
                x=int(full.right() - avatar_w - 18),
                y=int(system_top - avatar_h + max(10, min(15, int(taskbar_h * 0.10) + 4))),
                taskbar_h=int(taskbar_h),
                taskbar_top=int(system_top),
                taskbar_bottom=int(strip_bottom),
                backend="off",
                comfyui_active=bool(comfy),
                score=999.0,
                reserved_left=0,
                reserved_right=0,
                floor_origin="sistema",
            )

        if np is not None and cv2 is not None:
            try:
                strip = self._capture_strip_np(img)
                if strip is not None:
                    result = self._analyze_numpy(strip, strip_top, strip_bottom, full, taskbar_h, avatar_w, avatar_h, comfy, system_top)
                    if result is not None:
                        return result
            except Exception:
                pass

        try:
            result = self._analyze_lite(img, strip_top, strip_bottom, full, taskbar_h, avatar_w, avatar_h, comfy, system_top)
            if result is not None:
                return result
        except Exception:
            pass

        self._last_backend = "off"
        return VisionAnchorResult(
            x=int(full.right() - avatar_w - 18),
            y=int(system_top - avatar_h + max(10, min(15, int(taskbar_h * 0.10) + 4))),
            taskbar_h=int(taskbar_h),
            taskbar_top=int(system_top),
            taskbar_bottom=int(strip_bottom),
            backend="off",
            comfyui_active=bool(comfy),
            score=999.0,
            reserved_left=0,
            reserved_right=0,
            floor_origin="sistema",
        )
