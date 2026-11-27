@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 18+ is required: https://nodejs.org & pause & exit /b 1)
set /p APPID=Paste your Discord Application ID (Enter to skip): 
if not "%APPID%"=="" node app\cli.js set-app-id %APPID%
node app\cli.js install
node app\cli.js doctor
pause
