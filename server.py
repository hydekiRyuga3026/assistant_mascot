import asyncio
import json
import random
import mimetypes
from dataclasses import dataclass, asdict

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

AVATAR_RUNTIME_VERSION = "yaw-sync-20260402-cleanstart-v49"

mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("application/javascript", ".mjs")

app = FastAPI()

@dataclass
class AvatarState:
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0
    mode: str = "idle"
    float_enabled: bool = False

STATE = AvatarState()
CLIENTS: set[WebSocket] = set()

async def broadcast(msg: dict):
    dead = []
    data = json.dumps(msg)
    for ws in CLIENTS:
        try:
            await ws.send_text(data)
        except Exception:
            dead.append(ws)
    for ws in dead:
        CLIENTS.discard(ws)

@app.get('/healthz')
async def healthz():
    return JSONResponse({"ok": True, "runtime_version": AVATAR_RUNTIME_VERSION})

@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    CLIENTS.add(ws)
    await ws.send_text(json.dumps({
        "type": "state",
        "state": asdict(STATE),
        "runtime_version": AVATAR_RUNTIME_VERSION,
    }))

    try:
        while True:
            raw = await ws.receive_text()
            msg = json.loads(raw)

            if msg.get("type") == "set_target":
                STATE.x = float(msg.get("x", STATE.x))
                STATE.z = float(msg.get("z", STATE.z))
                STATE.mode = "walk"
                await broadcast({
                    "type": "state",
                    "state": asdict(STATE),
                    "runtime_version": AVATAR_RUNTIME_VERSION,
                })

            elif msg.get("type") == "set_mode":
                mode = msg.get("mode", "idle")
                if mode in ("idle", "walk", "float"):
                    STATE.mode = mode
                    if mode == "float":
                        STATE.float_enabled = True
                    await broadcast({
                        "type": "state",
                        "state": asdict(STATE),
                        "runtime_version": AVATAR_RUNTIME_VERSION,
                    })

            elif msg.get("type") == "toggle_float":
                STATE.float_enabled = not STATE.float_enabled
                STATE.mode = "float" if STATE.float_enabled else "idle"
                await broadcast({
                    "type": "state",
                    "state": asdict(STATE),
                    "runtime_version": AVATAR_RUNTIME_VERSION,
                })

    except WebSocketDisconnect:
        CLIENTS.discard(ws)

async def autonomous_loop():
    await asyncio.sleep(1.5)
    while True:
        await asyncio.sleep(random.uniform(8, 14))
        if not CLIENTS:
            continue
        if random.random() < 0.7:
            STATE.x = random.uniform(-2.0, 2.0)
            STATE.z = random.uniform(-2.0, 2.0)
            STATE.mode = "walk"
        else:
            STATE.float_enabled = True
            STATE.mode = "float"
        await broadcast({
            "type": "state",
            "state": asdict(STATE),
            "runtime_version": AVATAR_RUNTIME_VERSION,
        })

@app.on_event("startup")
async def _startup():
    asyncio.create_task(autonomous_loop())

app.mount("/", StaticFiles(directory="web", html=True), name="web")
