@echo off
rem Double-click: save the cPanel MySQL password for PixDesk. Opens in its own window so you can type.
title PixDesk - MySQL password
cd /d "%~dp0.."
echo.
echo  PixDesk - connect to your cPanel MySQL
echo  ----------------------------------------
echo  Click inside this window, then type or right-click to paste the password
echo  of the MySQL user pixgads_crm and press Enter. It shows as *.
echo.
"C:\Program Files\nodejs\node.exe" node_modules\tsx\dist\cli.mjs scripts\mysql-env.ts
echo.
pause
