from __future__ import annotations

import json
import sys
import time

from PyQt6.QtCore import Qt, QTimer
from PyQt6.QtWidgets import (
    QApplication,
    QWidget,
    QVBoxLayout,
    QHBoxLayout,
    QPushButton,
    QLabel,
    QGridLayout,
    QFrame,
    QScrollArea,
)

from qt_ipc import STATE_PATH, CMD_PATH
from qt_icon import build_app_icon


def send_command(op: str, **extra):
    try:
        payload = {"op": op, "nonce": time.time_ns()}
        payload.update(extra)
        CMD_PATH.write_text(json.dumps(payload), encoding="utf-8")
    except Exception:
        pass


class ControlPanel(QWidget):
    def __init__(self):
        super().__init__()
        self.is_attached = False
        self._ik_enabled = False
        self._heavy_enabled = False
        self._auto_patrol_enabled = False
        self._patrol_enabled = False
        self._setup_ui()

        self.follow_timer = QTimer(self)
        self.follow_timer.timeout.connect(self._follow_avatar)
        self.follow_timer.start(180)

        self.state_timer = QTimer(self)
        self.state_timer.timeout.connect(self._refresh_from_state)
        self.state_timer.start(320)

    def _setup_ui(self):
        self.setWindowTitle("Sala de controles")
        self.setWindowIcon(build_app_icon())
        self.setWindowFlags(
            Qt.WindowType.Window
            | Qt.WindowType.WindowStaysOnTopHint
            | Qt.WindowType.CustomizeWindowHint
            | Qt.WindowType.WindowTitleHint
            | Qt.WindowType.WindowMinimizeButtonHint
            | Qt.WindowType.WindowCloseButtonHint
        )
        self.setMinimumWidth(470)
        self.setMinimumHeight(460)
        self.resize(500, 760)
        self.setStyleSheet(
            """
            QWidget {
                background: #0d1016;
                color: #eef2ff;
                font: 10pt 'Segoe UI';
            }
            QScrollArea { border: none; background: transparent; }
            QScrollBar:vertical {
                background: rgba(255,255,255,0.04);
                width: 11px;
                border-radius: 5px;
                margin: 6px 2px 6px 2px;
            }
            QScrollBar::handle:vertical {
                background: rgba(134, 174, 248, 0.65);
                min-height: 24px;
                border-radius: 5px;
            }
            QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical {
                height: 0px;
                background: transparent;
            }
            QFrame#card {
                background: rgba(10, 14, 22, 0.97);
                border: 1px solid rgba(90, 120, 170, 0.48);
                border-radius: 16px;
            }
            QFrame#debugCard {
                background: rgba(7, 10, 16, 0.98);
                border: 1px solid rgba(80, 100, 145, 0.32);
                border-radius: 12px;
            }
            QLabel#title {
                font: 700 11.5pt 'Segoe UI';
                color: #f8fbff;
            }
            QLabel#subtle {
                color: #9aa8c7;
                font: 600 8.5pt 'Segoe UI';
            }
            QLabel#status {
                color: #d6def2;
                font: 600 8.5pt 'Segoe UI';
                padding: 2px 4px;
            }
            QLabel#dbgHead {
                color: #86aef8;
                font: 700 8.7pt 'Segoe UI';
            }
            QLabel#dbgVal {
                color: #e8eefc;
                font: 600 8.7pt 'Consolas';
                background: rgba(255,255,255,0.03);
                border-radius: 7px;
                padding: 3px 6px;
            }
            QPushButton {
                min-height: 32px;
                padding: 4px 10px;
                border-radius: 10px;
                border: 1px solid rgba(160, 180, 210, 0.16);
                background: #f4f7ff;
                color: #111827;
                font: 700 8.7pt 'Segoe UI';
            }
            QPushButton:hover {
                background: #ffffff;
                border: 1px solid rgba(96, 165, 250, 0.45);
            }
            QPushButton:pressed {
                background: #dbeafe;
            }
            QPushButton#toggleOn {
                background: #c7f9d4;
                color: #0b3b1f;
                border: 1px solid rgba(34, 197, 94, 0.45);
            }
            QPushButton#toggleOff {
                background: #ffe1e1;
                color: #6f1d1b;
                border: 1px solid rgba(239, 68, 68, 0.35);
            }
            QPushButton#anchorBtn {
                background: #dbeafe;
                color: #12355b;
            }
            QPushButton#dangerBtn {
                background: #fee2e2;
                color: #7f1d1d;
            }
            QPushButton#followBtn {
                background: #eef6ff;
                color: #17365d;
            }
            QPushButton#walkBtn {
                background: #d9f99d;
                color: #365314;
            }
            """
        )

        outer = QVBoxLayout(self)
        outer.setContentsMargins(8, 8, 8, 8)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        outer.addWidget(scroll)

        host = QWidget()
        scroll.setWidget(host)
        host_layout = QVBoxLayout(host)
        host_layout.setContentsMargins(0, 0, 0, 0)

        card = QFrame()
        card.setObjectName("card")
        host_layout.addWidget(card)

        root = QVBoxLayout(card)
        root.setContentsMargins(12, 12, 12, 12)
        root.setSpacing(8)

        top = QHBoxLayout()
        top.setSpacing(8)
        root.addLayout(top)

        title_box = QVBoxLayout()
        title_box.setSpacing(1)
        self.title = QLabel("Sala de controles")
        self.title.setObjectName("title")
        self.subtitle = QLabel("Panel libre • puedes minimizarlo • visión media con GPU si está libre")
        self.subtitle.setObjectName("subtle")
        title_box.addWidget(self.title)
        title_box.addWidget(self.subtitle)
        top.addLayout(title_box, 1)

        self.status = QLabel("Cargando estado...")
        self.status.setObjectName("status")
        top.addWidget(self.status, 0, Qt.AlignmentFlag.AlignRight | Qt.AlignmentFlag.AlignVCenter)

        grid = QGridLayout()
        grid.setHorizontalSpacing(8)
        grid.setVerticalSpacing(8)
        root.addLayout(grid)

        def mk_btn(text, handler, object_name: str | None = None):
            btn = QPushButton(text)
            if object_name:
                btn.setObjectName(object_name)
            btn.clicked.connect(handler)
            btn.setCursor(Qt.CursorShape.PointingHandCursor)
            return btn

        grid.addWidget(QLabel("Tamaño"), 0, 0)
        grid.addWidget(mk_btn("−", lambda: send_command("scale_down")), 0, 1)
        grid.addWidget(mk_btn("Reset", lambda: send_command("scale_reset")), 0, 2)
        grid.addWidget(mk_btn("+", lambda: send_command("scale_up")), 0, 3)

        grid.addWidget(QLabel("Piso"), 1, 0)
        grid.addWidget(mk_btn("Subir", lambda: send_command("floor_raise")), 1, 1)
        grid.addWidget(mk_btn("Reset", lambda: send_command("floor_reset")), 1, 2)
        grid.addWidget(mk_btn("Bajar", lambda: send_command("floor_lower")), 1, 3)

        grid.addWidget(QLabel("Posición"), 2, 0)
        grid.addWidget(mk_btn("←", lambda: send_command("move_avatar", dx=-20)), 2, 1)
        grid.addWidget(mk_btn("↑", lambda: send_command("move_avatar", dy=-20)), 2, 2)
        grid.addWidget(mk_btn("→", lambda: send_command("move_avatar", dx=20)), 2, 3)

        grid.addWidget(QLabel("Posición"), 3, 0)
        grid.addWidget(mk_btn("↓", lambda: send_command("move_avatar", dy=20)), 3, 1)
        grid.addWidget(mk_btn("Centrar X", lambda: send_command("reset_avatar_x")), 3, 2)
        grid.addWidget(mk_btn("Guardar", lambda: send_command("save_anchor_now"), "anchorBtn"), 3, 3)

        grid.addWidget(QLabel("Acción"), 4, 0)
        grid.addWidget(mk_btn("Recargar", lambda: send_command("reload")), 4, 1)
        grid.addWidget(mk_btn("Click", lambda: send_command("toggle_clickthrough")), 4, 2)
        grid.addWidget(mk_btn("Pegar barra", lambda: send_command("dock_taskbar"), "anchorBtn"), 4, 3)

        grid.addWidget(QLabel("Auto"), 5, 0)
        grid.addWidget(mk_btn("Autoajuste", lambda: send_command("autofit_taskbar"), "anchorBtn"), 5, 1, 1, 3)

        grid.addWidget(QLabel("Muestras"), 6, 0)
        grid.addWidget(mk_btn("Tomar 4", lambda: send_command("sample_batch"), "anchorBtn"), 6, 1)
        grid.addWidget(mk_btn("Reset muestras", lambda: send_command("reset_samples"), "dangerBtn"), 6, 2)
        self.btn_auto_sample = mk_btn("Auto muestras OFF", self.toggle_auto_sample, "followBtn")
        grid.addWidget(self.btn_auto_sample, 6, 3)

        grid.addWidget(QLabel("Giro"), 7, 0)
        grid.addWidget(mk_btn("-45°", lambda: send_command("turn_left_45"), "anchorBtn"), 7, 1)
        grid.addWidget(mk_btn("Guardar frente", lambda: send_command("save_turn_front"), "anchorBtn"), 7, 2)
        grid.addWidget(mk_btn("+45°", lambda: send_command("turn_right_45"), "anchorBtn"), 7, 3)

        grid.addWidget(QLabel("Caminar"), 8, 0)
        grid.addWidget(mk_btn("Iniciar", lambda: send_command("start_patrol"), "walkBtn"), 8, 1)
        grid.addWidget(mk_btn("Detener", lambda: send_command("stop_patrol"), "dangerBtn"), 8, 2)
        self.btn_auto_patrol = mk_btn("Auto caminar OFF", self.toggle_auto_patrol, "followBtn")
        grid.addWidget(self.btn_auto_patrol, 8, 3)

        grid.addWidget(QLabel("Plus"), 9, 0)
        self.btn_spin_trained = mk_btn("Girar 360°", lambda: send_command("spin_trained"), "anchorBtn")
        grid.addWidget(self.btn_spin_trained, 9, 1, 1, 3)

        toggles = QHBoxLayout()
        toggles.setSpacing(8)
        root.addLayout(toggles)

        self.btn_ik = mk_btn("IK OFF", self.toggle_ik)
        toggles.addWidget(self.btn_ik)

        self.btn_heavy = mk_btn("Heavy OFF", self.toggle_heavy)
        toggles.addWidget(self.btn_heavy)

        toggles.addWidget(mk_btn("Restart Intro", lambda: send_command("restart_intro")))

        debug_card = QFrame()
        debug_card.setObjectName("debugCard")
        root.addWidget(debug_card)
        dbg_layout = QGridLayout(debug_card)
        dbg_layout.setContentsMargins(10, 8, 10, 8)
        dbg_layout.setHorizontalSpacing(10)
        dbg_layout.setVerticalSpacing(6)

        def dbg_row(r: int, head: str):
            lab_h = QLabel(head)
            lab_h.setObjectName("dbgHead")
            lab_v = QLabel("--")
            lab_v.setObjectName("dbgVal")
            dbg_layout.addWidget(lab_h, r, 0)
            dbg_layout.addWidget(lab_v, r, 1)
            return lab_v

        self.dbg_phase = dbg_row(0, "Estado")
        self.dbg_floor = dbg_row(1, "Piso")
        self.dbg_anchor = dbg_row(2, "Anclaje")
        self.dbg_vision = dbg_row(3, "Visión")
        self.dbg_gpu = dbg_row(4, "GPU/Comfy")
        self.dbg_sample = dbg_row(5, "Muestras")
        self.dbg_auto = dbg_row(6, "Auto")
        self.dbg_topbar = dbg_row(7, "Top barra detectado")
        self.dbg_origin = dbg_row(8, "Origen piso")
        self.dbg_facing = dbg_row(9, "Mirando")
        self.dbg_turn_mem = dbg_row(10, "Memoria giro")
        self.dbg_turning = dbg_row(11, "¿Girando?")
        self.dbg_turn_steps = dbg_row(12, "Pasos 45°")
        self.dbg_turn_current = dbg_row(13, "Yaw actual")
        self.dbg_turn_target = dbg_row(14, "Yaw objetivo")
        self.dbg_turn_trained = dbg_row(15, "Entrenado")

        bottom = QHBoxLayout()
        bottom.setSpacing(8)
        root.addLayout(bottom)

        self.btn_attach = mk_btn("Seguir avatar", self.toggle_attach, "followBtn")
        bottom.addWidget(self.btn_attach)
        bottom.addStretch(1)
        bottom.addWidget(mk_btn("Cerrar", self.close_all, "dangerBtn"))

    def close_all(self):
        send_command("close")
        QApplication.instance().quit()

    def toggle_attach(self):
        self.is_attached = not self.is_attached
        self.btn_attach.setText("Soltar panel" if self.is_attached else "Seguir avatar")
        self.subtitle.setText(
            "Siguiendo al avatar"
            if self.is_attached
            else "Panel libre • puedes minimizarlo • visión media con GPU si está libre"
        )
        if self.is_attached:
            self._follow_avatar()

    def toggle_ik(self):
        if self._ik_enabled:
            send_command("ik_off")
            self._ik_enabled = False
        else:
            send_command("ik_on")
            self._ik_enabled = True
        self._refresh_buttons()

    def toggle_heavy(self):
        if self._heavy_enabled:
            send_command("heavy_off")
            self._heavy_enabled = False
        else:
            send_command("heavy_on")
            self._heavy_enabled = True
        self._refresh_buttons()

    def toggle_auto_sample(self):
        send_command("toggle_auto_sample")

    def toggle_auto_patrol(self):
        send_command("toggle_auto_patrol")

    def _refresh_buttons(self):
        self.btn_ik.setText("IK ON" if self._ik_enabled else "IK OFF")
        self.btn_ik.setObjectName("toggleOn" if self._ik_enabled else "toggleOff")
        self.btn_ik.style().unpolish(self.btn_ik)
        self.btn_ik.style().polish(self.btn_ik)

        self.btn_heavy.setText("Heavy ON" if self._heavy_enabled else "Heavy OFF")
        self.btn_heavy.setObjectName("toggleOn" if self._heavy_enabled else "toggleOff")
        self.btn_heavy.style().unpolish(self.btn_heavy)
        self.btn_heavy.style().polish(self.btn_heavy)

    def _refresh_from_state(self):
        if not STATE_PATH.exists():
            self.status.setText("Esperando avatar")
            for lab in (
                self.dbg_phase, self.dbg_floor, self.dbg_anchor, self.dbg_vision,
                self.dbg_gpu, self.dbg_sample, self.dbg_auto, self.dbg_topbar,
                self.dbg_origin, self.dbg_facing, self.dbg_turn_mem,
                self.dbg_turning, self.dbg_turn_steps, self.dbg_turn_current, self.dbg_turn_target, self.dbg_turn_trained,
            ):
                lab.setText("--")
            return
        try:
            st = json.loads(STATE_PATH.read_text(encoding="utf-8"))
        except Exception:
            return

        self._ik_enabled = bool(st.get("ik_enabled", False))
        self._heavy_enabled = bool(st.get("heavy_enabled", False))
        self._auto_patrol_enabled = bool(st.get("patrol_auto_enabled", False))
        self._patrol_enabled = bool(st.get("patrol_enabled", False))
        self._refresh_buttons()

        click_txt = "Click libre" if not bool(st.get("click_through", True)) else "ClickThrough"
        anchor_txt = "Pegado" if bool(st.get("taskbar_anchor", True)) else "Libre"
        self.status.setText(f"{anchor_txt} • {click_txt}")
        self.dbg_phase.setText(str(st.get("debug_phase", "static_base")))
        self.dbg_floor.setText(f"bias {float(st.get('debug_floor_bias', 0.0)):.2f}")
        self.dbg_anchor.setText(str(st.get("anchor_mode", "taskbar")))
        vbackend = str(st.get("vision_backend", "off"))
        vconf = float(st.get("vision_floor_confidence", 0.0) or 0.0)
        if vbackend == "off":
            vtxt = "off (sin análisis visual)"
        elif vbackend == "lite-qt":
            vtxt = f"lite-qt • piso {vconf:.0%}"
        else:
            vtxt = f"{vbackend} • piso {vconf:.0%}"
        self.dbg_vision.setText(vtxt)
        self.dbg_gpu.setText("ComfyUI activo" if bool(st.get("comfyui_active", False)) else "GPU libre")
        self.dbg_sample.setText(str(st.get("sample_status", "listo")))
        auto_txt = str(st.get("auto_sample_label", "manual"))
        self.dbg_auto.setText(auto_txt)
        self.dbg_topbar.setText(f"{int(st.get('detected_taskbar_top', 0))} px")
        self.dbg_origin.setText(str(st.get("floor_origin", "sistema")))
        self.dbg_facing.setText(str(st.get("facing_label", "front")))
        self.dbg_turn_mem.setText(str(st.get("turn_memory_summary", "sin memoria")))
        self.dbg_turning.setText("sí" if bool(st.get("turn_is_rotating", False)) else "no")
        self.dbg_turn_steps.setText(str(int(st.get("turn_steps_45", 0))))
        self.dbg_turn_current.setText(f"{float(st.get('turn_current_deg', 0.0)):.1f}°")
        self.dbg_turn_target.setText(f"{float(st.get('turn_target_deg', 0.0)):.1f}°  (Δ {float(st.get('turn_delta_deg', 0.0)):.1f}° / cmd {float(st.get('turn_last_cmd_deg', 0.0)):.0f}°)")
        trained = bool(st.get("turn_trained", False))
        self.dbg_turn_trained.setText("sí" if trained else "no")
        self.btn_spin_trained.setEnabled(trained)
        self.btn_spin_trained.setToolTip("Disponible cuando el frente ya fue guardado y hay memoria básica de giro" if trained else "Entrénalo primero: guarda frente y corrige algunos giros")
        self.btn_auto_sample.setText("Auto muestras ON" if bool(st.get("auto_sample_enabled", False)) else "Auto muestras OFF")
        self.btn_auto_sample.setObjectName("toggleOn" if bool(st.get("auto_sample_enabled", False)) else "followBtn")
        self.btn_auto_sample.style().unpolish(self.btn_auto_sample)
        self.btn_auto_sample.style().polish(self.btn_auto_sample)

        self.btn_auto_patrol.setText("Auto caminar ON" if self._auto_patrol_enabled else "Auto caminar OFF")
        self.btn_auto_patrol.setObjectName("toggleOn" if self._auto_patrol_enabled else "followBtn")
        self.btn_auto_patrol.style().unpolish(self.btn_auto_patrol)
        self.btn_auto_patrol.style().polish(self.btn_auto_patrol)

        if self.is_attached and not self.isMinimized():
            self._follow_avatar_with_state(st)

    def _follow_avatar(self):
        if not self.is_attached or not STATE_PATH.exists() or self.isMinimized():
            return
        try:
            st = json.loads(STATE_PATH.read_text(encoding="utf-8"))
        except Exception:
            return
        self._follow_avatar_with_state(st)

    def _follow_avatar_with_state(self, st: dict):
        try:
            x = int(st.get("x", 0))
            y = int(st.get("y", 0))
            w = int(st.get("w", 220))
            h = int(st.get("h", 420))
        except Exception:
            return

        screen = QApplication.primaryScreen().availableGeometry()
        panel_x = x - self.width() - 18
        panel_y = y + max(0, h - self.height() - 12)

        panel_x = max(screen.left() + 4, min(panel_x, screen.right() - self.width() - 4))
        panel_y = max(screen.top() + 4, min(panel_y, screen.bottom() - self.height() - 4))
        self.move(panel_x, panel_y)

    def closeEvent(self, ev):
        try:
            send_command("close")
        except Exception:
            pass
        super().closeEvent(ev)


def main():
    app = QApplication(sys.argv)
    app.setApplicationName("Sala de controles")
    app.setWindowIcon(build_app_icon())
    w = ControlPanel()
    w.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
