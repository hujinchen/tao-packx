@echo off
setlocal
pushd "%~dp0"
node packx.mjs "..\tao-unix" --icon static/image/tao-logo.png
set "status=%errorlevel%"
if "%status%"=="0" start "" explorer.exe "%~dp0output"
popd
pause
exit /b %status%
