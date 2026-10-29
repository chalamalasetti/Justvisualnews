@echo off
REM Double-click on Windows to start Just Visual News.
cd /d "%~dp0"
if not exist node_modules call npm install
npm run app
pause
