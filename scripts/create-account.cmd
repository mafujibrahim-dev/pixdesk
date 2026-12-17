@echo off
rem Double-click to create your PixDesk account. Opens in its own window.
title PixDesk - create your account
cd /d "%~dp0.."
echo.
echo  PixDesk: create your account
echo  ----------------------------
echo  Click inside this window, type your password and press Enter.
echo  Each letter shows as a * so you can see it working.
echo  Tip: right-click pastes, if you copied the password from Notepad.
echo.
"C:\Program Files\nodejs\node.exe" node_modules\tsx\dist\cli.mjs scripts\create-owner.ts
echo.
pause
