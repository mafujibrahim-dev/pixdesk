@echo off
rem Double-click: connect your Telegram bot to PixDesk. Opens in its own window so you can type.
title PixDesk - Telegram bot
cd /d "%~dp0.."
echo.
echo  PixDesk - connect your Telegram bot
echo  ----------------------------------------
echo  1. In Telegram, message @BotFather, send /newbot and follow the steps.
echo  2. It gives you a token like 123456789:AAE...  Copy it.
echo  3. Click inside this window, right-click to paste, press Enter. It shows as *.
echo.
"C:\Program Files\nodejs\node.exe" node_modules\tsx\dist\cli.mjs scripts\telegram-init.ts
echo.
pause
