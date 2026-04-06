from __future__ import annotations

import os
import sys
import time

from PyQt6.QtCore import Qt, QUrl, QTimer, QCoreApplication
from PyQt6.QtGui import QColor
from PyQt6.QtWidgets import QApplication, QWidget, QVBoxLayout
from PyQt6.QtWebEngineCore import QWebEngineProfile, QWebEnginePage
from PyQt6.QtWebEngineWidgets import QWebEngineView
from PyQt6.QtQuick import QQuickWindow, QSGRendererInterface

from qt_icon import build_app_icon
from vision_taskbar import VisualTaskbarAnalyzer
from .anchor import AvatarAnchorMixin
from .bootstrap import AvatarBootstrapMixin
from .constants import BASE_URL
from .ipc import AvatarIpcMixin
from .patrol import AvatarPatrolMixin


class DiagnosticPage(QWebEnginePage):
    def __init__(self, owner, parent=None):
        super().__init__(parent)
        self._owner = owner

    def javaScriptConsoleMessage(self, level, message, lineNumber, sourceID):
        try:
            text = f"js:{lineNumber}:{message}"
            lower = str(message).lower()
            payload = {"js_console": text[:500]}
            if any(x in lower for x in ("error", "fail", "exception", "webgl", "renderer", "context", "gpu")):
                self._owner._load_error = text[:500]
                self._owner._write_boot_state("runtime-wait", payload)
            else:
                self._owner._write_boot_state(self._owner._debug_phase or "runtime-wait", payload)
        except Exception:
            pass
        super().javaScriptConsoleMessage(level, message, lineNumber, sourceID)


class AvatarWindow(AvatarBootstrapMixin, AvatarAnchorMixin, AvatarPatrolMixin, AvatarIpcMixin, QWidget):
    def __init__(self):
        super().__init__()
        self._pid = os.getpid()
        self._always_on_top = True
        self._click_through = True
        self._is_ready = False
        self._ik_enabled = True
        self._heavy_enabled = True
        self._taskbar_anchor = True
        self._window_nudge_x = -52
        self._window_nudge_y = 0
        self._taskbar_overlap_px = 14
        self._debug_phase = "boot"
        self._debug_floor_bias = 0.0
        self._debug_facing_label = "front"
        self._debug_turn_memory_summary = "sin memoria"
        self._debug_turn_steps_45 = 0
        self._debug_turn_is_rotating = False
        self._debug_turn_current_deg = 0.0
        self._debug_turn_target_deg = 0.0
        self._debug_turn_delta_deg = 0.0
        self._debug_turn_last_cmd_deg = 0.0
        self._debug_turn_trained = False
        self._version_token = int(time.time())
        self._runtime_ready = False
        self._model_loaded = False
        self._runtime_version = "desconocido"
        self._runtime_ready_deadline = 0.0
        self._web_loaded = False
        self._load_error = ""
        self._load_started_at = time.time()
        self._diagnostic_visible = True
        self._mouse_follow_enabled = True
        self._mouse_follow_interval_ms = 650
        self._vision = VisualTaskbarAnalyzer()
        self._vision_backend = "off"
        self._comfyui_active = False
        self._anchor_mode = "taskbar"
        self._auto_sample_enabled = False
        self._auto_sample_interval_ms = 300000
        self._auto_sample_label = "manual"
        self._sample_status = "listo"
        self._patrol_enabled = False
        self._patrol_auto_enabled = False
        self._patrol_dir = -1
        self._patrol_speed_px = 1
        self._patrol_margin_px = 2
        self._patrol_cycle = ["observe", "turn", "lean", "sit"]
        self._patrol_cycle_index = 0
        self._patrol_pause_until = 0.0
        self._patrol_action = "none"
        self._patrol_sequence = []
        self._patrol_sequence_item = None
        self._patrol_action_until = 0.0
        self._patrol_action_started = 0.0
        self._patrol_boot_until = 0.0
        self._patrol_last_push = 0.0
        self._vision_floor_confidence = 0.0
        self._detected_taskbar_top = 0
        self._floor_origin = "sistema"
        self._guided_taskbar_top = None
        self._manual_floor_hold_until = 0.0
        self._compat_mode = os.environ.get("AVATAR_QT_COMPAT", "0") == "1"
        self._load_persisted_floor()
        self._setup_ui()

        self.state_timer = QTimer(self)
        self.state_timer.timeout.connect(self._write_state)
        self.state_timer.start(180)
        self.cmd_timer = QTimer(self)
        self.cmd_timer.timeout.connect(self._process_command)
        self.cmd_timer.start(120)
        self.top_timer = QTimer(self)
        self.top_timer.timeout.connect(self._keep_topmost)
        self.top_timer.start(1500)
        self.vision_timer = QTimer(self)
        self.vision_timer.timeout.connect(self._vision_tick)
        self.vision_timer.start(4200)
        self.auto_sample_timer = QTimer(self)
        self.auto_sample_timer.timeout.connect(self._auto_sample_tick)
        self.patrol_timer = QTimer(self)
        self.patrol_timer.timeout.connect(self._patrol_tick)
        self.patrol_timer.start(33)
        self.mouse_timer = QTimer(self)
        self.mouse_timer.timeout.connect(self._mouse_follow_tick)
        self.mouse_timer.start(self._mouse_follow_interval_ms)
        QTimer.singleShot(120, lambda: self._write_boot_state("boot"))

    def _apply_flags(self):
        flags = Qt.WindowType.Window | Qt.WindowType.FramelessWindowHint | Qt.WindowType.Tool
        if self._always_on_top:
            flags |= Qt.WindowType.WindowStaysOnTopHint
        if self._click_through:
            flags |= Qt.WindowType.WindowTransparentForInput
        self.setWindowFlags(flags)

    def _setup_ui(self):
        self.setWindowTitle("Asistente Virtual")
        self.setWindowIcon(build_app_icon())
        self._apply_flags()
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self.setAttribute(Qt.WidgetAttribute.WA_NoSystemBackground, True)
        self.resize(220, 420)
        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)
        self.web = QWebEngineView()
        self.page = DiagnosticPage(self, self.web)
        self.web.setPage(self.page)
        try:
            prof = self.web.page().profile()
            prof.setHttpCacheType(QWebEngineProfile.HttpCacheType.NoCache)
            prof.clearHttpCache()
        except Exception:
            pass
        self.web.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self.web.page().setBackgroundColor(QColor(0, 0, 0, 0))
        self.web.setStyleSheet("background: transparent; border: none;")
        self._current_url = f"{BASE_URL}?v={self._version_token}"
        try:
            self.web.page().renderProcessTerminated.connect(self._on_render_process_terminated)
        except Exception:
            pass
        self.web.loadFinished.connect(self._on_web_loaded)
        root.addWidget(self.web, 1)
        self._place_bottom_right()
        # QWebEngine puede quedarse sin emitir loadFinished si la ventana nunca se muestra.
        # Mostramos un host casi transparente mientras carga para destrabar la navegación.
        self.setWindowOpacity(0.01)
        self.show()
        self._write_boot_state("window-created", {"compat_mode": self._compat_mode, "desktop_visible": True})
        self._write_boot_state("web-loading", {"compat_mode": self._compat_mode, "desktop_visible": True})
        self.web.load(QUrl(self._current_url))

    def _on_render_process_terminated(self, terminationStatus, exitCode):
        self._load_error = f"render-process-terminated:{terminationStatus}:{exitCode}"
        self._model_loaded = False
        self.setWindowOpacity(1.0)
        self.show()
        self._write_boot_state("load-error", {
            "compat_mode": self._compat_mode,
            "render_exit": int(exitCode) if exitCode is not None else -1,
            "renderer": "render-process-terminated",
            "desktop_visible": True,
            "model_loaded": False,
        })


def main():
    # Importante: fijar atributos gráficos ANTES de crear QApplication.
    try:
        QCoreApplication.setAttribute(Qt.ApplicationAttribute.AA_ShareOpenGLContexts, True)
    except Exception:
        pass
    try:
        QQuickWindow.setGraphicsApi(QSGRendererInterface.GraphicsApi.OpenGLRhi)
    except Exception:
        pass
    app = QApplication(sys.argv)
    app.setApplicationName("Asistente Virtual")
    app.setWindowIcon(build_app_icon())
    app.setQuitOnLastWindowClosed(True)
    _w = AvatarWindow()
    sys.exit(app.exec())
