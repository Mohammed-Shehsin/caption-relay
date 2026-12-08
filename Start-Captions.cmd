@echo off
setlocal
title Caption Relay - Local Engine
where py.exe >nul 2>nul
if errorlevel 1 goto usepython
py -3 "%~dp0engine\launch.py"
goto finished
:usepython
where python.exe >nul 2>nul
if errorlevel 1 goto missing
python "%~dp0engine\launch.py"
goto finished
:missing
echo Install 64-bit Python 3.13 or 3.12 from https://www.python.org/downloads/windows/
pause
exit /b 1
:finished
if errorlevel 1 (
  echo.
  echo Keep this error message if you need help with setup.
  pause
  exit /b 1
)
