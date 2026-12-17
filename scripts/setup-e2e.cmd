@echo off
rem Double-click: PixDesk - set up test sign-in. Opens in its own window so you can type.
title PixDesk - set up test sign-in
cd /d "%~dp0.."
echo.
echo  PixDesk - set up test sign-in
echo  ----------------------------------------
echo  Click inside this window before typing. Your password shows as *.
echo  Have your phone authenticator app ready for one 6-digit code.
echo.
"C:\Program Files\nodejs\node.exe" node_modules\tsx\dist\cli.mjs scripts\setup-e2e.ts
echo.
pause
