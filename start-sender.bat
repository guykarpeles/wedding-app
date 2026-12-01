@echo off
chcp 65001 >nul
title Wedding WhatsApp Auto-Sender
cd /d "%~dp0whatsapp-sender"
if not exist "node_modules" (
  echo Installing dependencies for the first time...
  set PUPPETEER_SKIP_DOWNLOAD=true
  set PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
  call npm install
)
echo Starting WhatsApp Auto-Sender...
node sender.js
pause
