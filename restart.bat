@echo off
taskkill /f /im python.exe 2>nul
timeout /t 1 /nobreak >nul
cd /d "%~dp0"
start "" python main.py
