@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File ".\Limpiar_Proyecto_Asistente.ps1"
