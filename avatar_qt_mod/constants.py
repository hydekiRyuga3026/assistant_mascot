from __future__ import annotations

import os
from pathlib import Path

SERVER_PORT = int(os.environ.get("AVATAR_SERVER_PORT", "8017"))
BASE_URL = f"http://127.0.0.1:{SERVER_PORT}/desktop_qt.html"
RUNTIME_VERSION_EXPECTED = "yaw-sync-20260402-cleanstart-v49"
PERSIST_PATH = Path(__file__).resolve().parent.parent / "avatar_floor_prefs.json"
