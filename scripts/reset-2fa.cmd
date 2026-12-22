@echo off
rem Double-click if you lost your phone: removes your authenticators so the next sign-in shows a new QR code.
title PixDesk - reset two-factor sign-in
cd /d "%~dp0.."
echo.
echo  PixDesk - reset two-factor sign-in (lost phone)
echo  ----------------------------------------
echo  Click inside this window before typing.
echo.
"C:\Program Files\nodejs\node.exe" node_modules\tsx\dist\cli.mjs scripts\reset-2fa.ts
echo.
pause
