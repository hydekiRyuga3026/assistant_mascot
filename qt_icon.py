from __future__ import annotations
from PyQt6.QtGui import QIcon, QPixmap, QPainter, QColor, QFont
from PyQt6.QtCore import Qt

def build_app_icon() -> QIcon:
    size = 128
    pix = QPixmap(size, size)
    pix.fill(Qt.GlobalColor.transparent)

    p = QPainter(pix)
    p.setRenderHint(QPainter.RenderHint.Antialiasing, True)

    p.setBrush(QColor(24, 28, 48))
    p.setPen(Qt.PenStyle.NoPen)
    p.drawRoundedRect(8, 8, size - 16, size - 16, 28, 28)

    p.setBrush(QColor(95, 130, 255))
    p.drawEllipse(22, 22, 84, 84)

    p.setPen(QColor(255, 255, 255))
    f = QFont("Segoe UI", 44, QFont.Weight.Bold)
    p.setFont(f)
    p.drawText(pix.rect(), Qt.AlignmentFlag.AlignCenter, "A")
    p.end()

    return QIcon(pix)
