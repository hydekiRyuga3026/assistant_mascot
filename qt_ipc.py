from __future__ import annotations
from pathlib import Path
import os
import re
import tempfile


def _session_id() -> str:
    raw = os.environ.get("AVATAR_QT_SESSION", "default")
    cleaned = re.sub(r"[^A-Za-z0-9_.-]", "_", str(raw)).strip("._")
    return cleaned or "default"

SESSION_ID = _session_id()
BASE_DIR = Path(tempfile.gettempdir()) / "assistant_qt_ipc" / SESSION_ID
BASE_DIR.mkdir(parents=True, exist_ok=True)

STATE_PATH = BASE_DIR / "avatar_state.json"
CMD_PATH = BASE_DIR / "avatar_command.json"
READY_PATH = BASE_DIR / "avatar_ready.flag"
SESSION_PATH = BASE_DIR / "session.txt"


def reset_ipc():
    BASE_DIR.mkdir(parents=True, exist_ok=True)
    for p in (STATE_PATH, CMD_PATH, READY_PATH):
        try:
            p.unlink()
        except FileNotFoundError:
            pass
    try:
        SESSION_PATH.write_text(SESSION_ID, encoding="utf-8")
    except Exception:
        pass
