from __future__ import annotations

import os


def _append_unique_flags(existing: str, extras: list[str]) -> str:
    parts = [p for p in existing.split() if p]
    seen = set(parts)
    for item in extras:
        if item and item not in seen:
            parts.append(item)
            seen.add(item)
    return " ".join(parts).strip()


def _set_default_qt_gpu_path() -> None:
    """Forzar una sola ruta gráfica estable: Qt WebEngine -> ANGLE -> D3D11.

    Evitamos mezclar software, swiftshader y flags contradictorios. El objetivo es
    que el proceso use siempre la misma ruta de render en esta máquina.
    """
    flags = os.environ.get("QTWEBENGINE_CHROMIUM_FLAGS", "").strip()
    extra = [
        "--use-gl=angle",
        "--use-angle=d3d11",
        "--ignore-gpu-blocklist",
        "--disable-features=Vulkan",
        "--enable-webgl",
        "--enable-unsafe-webgpu",
        "--enable-logging=stderr",
        "--log-level=1",
    ]
    os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = _append_unique_flags(flags, extra)
    os.environ.setdefault("QT_OPENGL", "desktop")
    os.environ.setdefault("QT_QUICK_BACKEND", "")
    os.environ.setdefault("QTWEBENGINE_DISABLE_SANDBOX", "1")


def _enable_compat_mode() -> None:
    flags = os.environ.get("QTWEBENGINE_CHROMIUM_FLAGS", "").strip()
    extra = [
        "--disable-gpu",
        "--disable-gpu-compositing",
        "--ignore-gpu-blocklist",
        "--enable-logging=stderr",
        "--log-level=1",
    ]
    os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = _append_unique_flags(flags, extra)
    os.environ.setdefault("QT_OPENGL", "software")
    os.environ.setdefault("QT_QUICK_BACKEND", "software")
    os.environ.setdefault("QTWEBENGINE_DISABLE_SANDBOX", "1")


if os.environ.get("AVATAR_QT_COMPAT", "0") == "1":
    _enable_compat_mode()
else:
    _set_default_qt_gpu_path()

from avatar_qt_mod.window import AvatarWindow, main

__all__ = ["AvatarWindow", "main"]

if __name__ == "__main__":
    main()
