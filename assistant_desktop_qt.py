from __future__ import annotations
import atexit
import json
import os
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import urlopen, Request

from PyQt6.QtCore import Qt, QTimer
from PyQt6.QtWidgets import QApplication, QLabel, QProgressBar, QPushButton, QVBoxLayout, QWidget

from qt_ipc import reset_ipc, READY_PATH, STATE_PATH, SESSION_ID
from qt_icon import build_app_icon

ROOT = Path(__file__).resolve().parent
LOG_DIR = ROOT / "logs"
LOG_DIR.mkdir(exist_ok=True)
LOCK_PATH = ROOT / "assistant_desktop.lock"


def _write_lock() -> None:
    try:
        LOCK_PATH.write_text(str(os.getpid()), encoding="utf-8")
    except Exception:
        pass


def _remove_lock() -> None:
    try:
        if LOCK_PATH.exists():
            pid = int((LOCK_PATH.read_text(encoding="utf-8") or "0").strip() or 0)
            if pid == os.getpid():
                LOCK_PATH.unlink(missing_ok=True)
    except Exception:
        pass


def _another_loader_running() -> bool:
    try:
        if not LOCK_PATH.exists():
            return False
        raw = (LOCK_PATH.read_text(encoding="utf-8") or "0").strip()
        pid = int(raw or 0)
        return pid > 0 and pid != os.getpid() and _pid_alive(pid)
    except Exception:
        return False

SERVER_PORT = int(os.environ.get("AVATAR_SERVER_PORT", "8017"))
SERVER_URL = f"http://127.0.0.1:{SERVER_PORT}/desktop_qt.html"
HEALTH_URL = f"http://127.0.0.1:{SERVER_PORT}/healthz"


def _server_python() -> str:
    venv_py = ROOT / ".venv" / "Scripts" / "python.exe"
    if venv_py.exists():
        return str(venv_py)
    return str(Path(sys.executable))


def _gui_python() -> str:
    exe = Path(_server_python())
    debug_visible = os.environ.get("AVATAR_DEBUG_VISIBLE", "0") == "1"
    if debug_visible:
        return str(exe)
    if exe.name.lower() == "python.exe":
        candidate = exe.with_name("pythonw.exe")
        if candidate.exists():
            return str(candidate)
    return str(exe)


def _detached_flags(no_window: bool = False) -> int:
    flags = 0
    if sys.platform.startswith("win"):
        for name in ("CREATE_NEW_PROCESS_GROUP", "DETACHED_PROCESS"):
            if hasattr(subprocess, name):
                flags |= getattr(subprocess, name)
        if no_window and hasattr(subprocess, "CREATE_NO_WINDOW"):
            flags |= subprocess.CREATE_NO_WINDOW
    return flags


def _spawn_env(compat: bool = False) -> dict:
    env = os.environ.copy()
    env["AVATAR_SERVER_PORT"] = str(SERVER_PORT)
    env["AVATAR_QT_SESSION"] = SESSION_ID
    env["AVATAR_FORCE_CLEAN_START"] = "1"
    if compat:
        env["AVATAR_QT_COMPAT"] = "1"
    return env


def spawn(script_name: str, *, compat: bool = False):
    py = _gui_python()
    kwargs = {"cwd": str(ROOT), "env": _spawn_env(compat=compat)}
    if sys.platform.startswith("win"):
        kwargs["creationflags"] = _detached_flags(no_window=False)
    return subprocess.Popen([py, str(ROOT / script_name)], **kwargs)


def _fetch_json(url: str, timeout: float = 1.2) -> dict:
    req = Request(url, headers={"Cache-Control": "no-cache"})
    with urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", "replace")
        return json.loads(raw)


def _server_responds(timeout: float = 1.2) -> bool:
    try:
        data = _fetch_json(HEALTH_URL, timeout=timeout)
        return bool(data.get("ok"))
    except Exception:
        return False


def _pid_alive(pid: int | None) -> bool:
    if not pid or pid <= 0:
        return False
    try:
        if sys.platform.startswith("win"):
            import ctypes
            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            handle = ctypes.windll.kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, int(pid))
            if handle:
                ctypes.windll.kernel32.CloseHandle(handle)
                return True
            return False
        os.kill(int(pid), 0)
        return True
    except Exception:
        return False


def _read_state() -> dict:
    if not STATE_PATH.exists():
        return {}
    try:
        data = json.loads(STATE_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _ensure_server_running() -> tuple[bool, str]:
    if _server_responds(timeout=1.0):
        return True, "Servidor ya disponible"

    py = _server_python()
    if not Path(py).exists():
        return False, "No se encontró Python para iniciar el servidor"

    env = _spawn_env(compat=False)
    cmd = [py, "-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", str(SERVER_PORT)]
    stdout_path = LOG_DIR / "assistant_server.log"
    stderr_path = LOG_DIR / "assistant_server.err.log"
    kwargs = {"cwd": str(ROOT), "env": env}
    if sys.platform.startswith("win"):
        kwargs["creationflags"] = _detached_flags(no_window=True)
        kwargs["stdin"] = subprocess.DEVNULL
    try:
        with open(stdout_path, "ab") as out, open(stderr_path, "ab") as err:
            kwargs["stdout"] = out
            kwargs["stderr"] = err
            proc = subprocess.Popen(cmd, **kwargs)
            (LOG_DIR / "assistant_server.pid").write_text(str(proc.pid), encoding="utf-8")
    except Exception as exc:
        return False, f"No se pudo iniciar el servidor: {exc}"

    for _ in range(40):
        time.sleep(0.35)
        if _server_responds(timeout=1.0):
            return True, "Servidor iniciado automáticamente"
    return False, "El servidor no respondió tras iniciar uvicorn"


class LoadingWindow(QWidget):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("Cargando asistente virtual")
        self.setWindowIcon(build_app_icon())
        self.setWindowFlags(Qt.WindowType.WindowStaysOnTopHint | Qt.WindowType.Tool)
        self.setMinimumWidth(440)
        self.setStyleSheet("background:#111827;color:#e5e7eb;font:10pt 'Segoe UI';")
        lay = QVBoxLayout(self)
        lay.setContentsMargins(18, 18, 18, 18)
        lay.setSpacing(10)
        self.title = QLabel("Iniciando asistente virtual...")
        self.title.setStyleSheet("font-size:16px;font-weight:600;")
        self.status = QLabel("Preparando arranque")
        self.detail = QLabel("Esperando estado del avatar")
        self.detail.setWordWrap(True)
        self.progress = QProgressBar()
        self.progress.setRange(0, 100)
        self.progress.setValue(6)
        self.progress.setTextVisible(True)
        self.progress.setFormat("%p%")
        self.version = QLabel("runtime: desconocido")
        self.btn = QPushButton("Abrir controles igualmente")
        self.btn.setEnabled(False)
        self.btn.clicked.connect(self._open_controls_anyway)
        lay.addWidget(self.title)
        lay.addWidget(self.status)
        lay.addWidget(self.detail)
        lay.addWidget(self.progress)
        lay.addWidget(self.version)
        lay.addWidget(self.btn)
        self.controls_opened = False
        self.avatar_proc = None
        self._started = time.time()
        self._compat_attempted = False
        self._compat_mode = False
        self._last_error = ""
        self._last_phase = "boot"
        self._closing = False
        self._avatar_pid = None
        self.timer = QTimer(self)
        self.timer.timeout.connect(self._tick)
        self.timer.start(180)

    def start(self):
        if _another_loader_running():
            self._loader_blocked = True
            self.status.setText("Ya hay un arranque en curso")
            self.detail.setText("Otra instancia del cargador ya está iniciando el asistente. Espera unos segundos o cierra la otra ventana.")
            self.progress.setValue(92)
            self.btn.setEnabled(False)
            self.show()
            return
        _write_lock()
        reset_ipc()
        self.status.setText("Verificando servidor local")
        self.detail.setText(f"{SERVER_URL}\nsesión: {SESSION_ID}")
        self.progress.setValue(14)
        ok, msg = _ensure_server_running()
        if not ok:
            self.status.setText("No se pudo iniciar el servidor")
            self.detail.setText(msg)
            self.progress.setValue(96)
            self.btn.setEnabled(False)
            self.show()
            return

        self.status.setText(msg)
        self.detail.setText("Arranque limpio: iniciando avatar en nueva sesión (ANGLE/D3D11)")
        self.progress.setValue(20)
        reset_ipc()
        self._compat_attempted = False
        self._compat_mode = False
        self.avatar_proc = spawn("assistant_avatar_qt.py", compat=False)
        self.show()

    def _phase_line(self, phase: str) -> str:
        labels = {
            "boot": "Preparando bootstrap",
            "window-created": "Ventana creada",
            "web-loading": "Cargando vista web del avatar",
            "web-loaded": "Vista web cargada",
            "runtime-wait": "Esperando runtime del avatar",
            "runtime-ready": "Runtime confirmado",
            "visible": "Mostrando ventana del avatar",
            "ready": "Avatar listo",
            "timeout-visible": "Avatar visible con timeout de runtime",
            "load-error": "La vista web falló, mostrando diagnóstico",
        }
        return labels.get(phase, phase)

    def _open_controls_anyway(self):
        if self.controls_opened:
            return
        spawn("assistant_controls_qt.py")
        self.controls_opened = True
        self.btn.setEnabled(False)

    def _finish_ready(self):
        if self._closing:
            return
        self._closing = True
        if not self.controls_opened:
            spawn("assistant_controls_qt.py")
            self.controls_opened = True
        self.progress.setValue(100)
        self.status.setText("Avatar listo")
        self.detail.setText("El avatar y los controles ya están disponibles")
        self.btn.setEnabled(False)
        self.timer.stop()
        QTimer.singleShot(650, self.close)

    def _avatar_alive(self, data: dict) -> bool:
        pid = int(data.get("pid") or self._avatar_pid or 0)
        if pid:
            self._avatar_pid = pid
        proc_alive = self.avatar_proc is not None and self.avatar_proc.poll() is None
        return proc_alive or _pid_alive(pid)

    def _tick(self):
        data = _read_state()
        if data and data.get("session_id") and data.get("session_id") != SESSION_ID:
            data = {}
        phase = str(data.get("phase", self._last_phase))
        self._last_phase = phase
        progress = int(data.get("progress", self.progress.value())) if data else self.progress.value()
        self.progress.setValue(max(self.progress.value(), max(0, min(100, progress))))
        self.status.setText(self._phase_line(phase))
        runtime = str(data.get("runtime_version", "desconocido"))
        self.version.setText(f"runtime: {runtime}")
        detail_bits = []
        if data.get("url"):
            detail_bits.append(str(data.get("url")))
        if data.get("error"):
            self._last_error = str(data.get("error"))
            detail_bits.append(f"error: {data.get('error')}")
        if data.get("js_console"):
            detail_bits.append(f"js: {data.get('js_console')}")
        if data.get("renderer"):
            detail_bits.append(f"renderer: {data.get('renderer')}")
        if data.get("webgl"):
            detail_bits.append(f"webgl: {data.get('webgl')}")
        if data.get("web_loaded"):
            detail_bits.append("web: ok")
        if data.get("visual_ready"):
            detail_bits.append("visual: ok")
        if data.get("runtime_ready"):
            detail_bits.append("runtime: ok")
        if data.get("full_ready"):
            detail_bits.append("full: ok")
        if data.get("desktop_visible"):
            detail_bits.append("ventana: visible")
        model_loaded = bool(data.get("model_loaded")) if "model_loaded" in data else False
        if "model_loaded" in data:
            detail_bits.append(f"modelo: {'ok' if model_loaded else 'no'}")
        if runtime != "desconocido" and model_loaded:
            detail_bits.append("puente: ok")
        if not detail_bits:
            detail_bits.append("Esperando telemetría del avatar...")
        self.detail.setText(" | ".join(detail_bits))

        alive = self._avatar_alive(data)
        visual_ready = bool(data.get("visual_ready"))
        runtime_ready = bool(data.get("runtime_ready"))
        full_ready = bool(data.get("full_ready"))
        web_loaded = bool(data.get("web_loaded"))
        desktop_visible = bool(data.get("desktop_visible"))
        ready_written = bool(data.get("ready_flag_written")) or READY_PATH.exists()

        # Éxito fuerte: señales explícitas de listo.
        if ready_written and (visual_ready or runtime_ready or full_ready or model_loaded):
            self._finish_ready(); return
        if alive and (visual_ready or runtime_ready or full_ready):
            self._finish_ready(); return

        # Éxito práctico: runtime conocido + evidencia de que la ventana/web ya abrió.
        if alive and runtime != "desconocido" and (desktop_visible or web_loaded or phase in {"runtime-ready", "ready", "visible"}):
            self._finish_ready(); return

        # Éxito tolerante: proceso vivo + runtime conocido + controles ya disponibles.
        if alive and runtime != "desconocido" and (self.controls_opened or ready_written):
            self._finish_ready(); return

        if (time.time() - self._started) > 3 and alive:
            self.btn.setEnabled(True)
            self.progress.setValue(max(self.progress.value(), 42))
            if runtime != "desconocido":
                self.status.setText("El avatar ya está cargando; runtime detectado")
            else:
                self.status.setText("El avatar ya está cargando; puedes abrir controles")

        elapsed = time.time() - self._started
        compat_hint = any(x in (self._last_error or "").lower() for x in ["webgl", "renderer", "render-process", "module-import", "context", "gpu"])
        if (not runtime_ready) and web_loaded and alive and (elapsed > 6.0 or compat_hint) and (not self._compat_attempted):
            self._compat_attempted = True
            self._compat_mode = True
            self.status.setText("Runtime atascado; reiniciando en modo compatibilidad")
            self.detail.setText("Se detectó carga web sin runtime listo. Reintentando con render tolerante de Qt/WebEngine.")
            self.progress.setValue(max(self.progress.value(), 48))
            try:
                if self.avatar_proc is not None and self.avatar_proc.poll() is None:
                    self.avatar_proc.terminate(); time.sleep(0.6)
            except Exception:
                pass
            reset_ipc()
            self.avatar_proc = spawn("assistant_avatar_qt.py", compat=True)
            self._started = time.time()
            self._last_phase = "boot"
            return

        if elapsed > 28 and alive and runtime == "desconocido" and (web_loaded or desktop_visible or self.controls_opened) and not (visual_ready or runtime_ready or full_ready or model_loaded):
            self.progress.setValue(max(self.progress.value(), 96))
            self.status.setText("El avatar no quedó listo")
            self.detail.setText("La vista web abrió, pero no llegó confirmación suficiente del runtime. Si el avatar ya es visible, abre controles y revisa el estado real del avatar.")
            self.btn.setEnabled(True)
            return

        if self.avatar_proc is not None and self.avatar_proc.poll() is not None and not ready_written and not alive:
            self.progress.setValue(max(self.progress.value(), 96))
            self.status.setText("El avatar cerró antes de quedar listo")
            extra = f" Último error: {self._last_error}" if self._last_error else ""
            self.detail.setText("Revisa assistant_avatar_qt.py en modo visible para ver el error real." + extra)
            self.btn.setEnabled(False)

    def closeEvent(self, event):
        _remove_lock()
        try:
            super().closeEvent(event)
        except Exception:
            event.accept()


def main():
    atexit.register(_remove_lock)
    app = QApplication(sys.argv)
    app.setApplicationName("Asistente Virtual")
    app.setWindowIcon(build_app_icon())
    app.setQuitOnLastWindowClosed(True)
    w = LoadingWindow()
    w.start()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
