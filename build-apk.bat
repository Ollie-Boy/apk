@echo off
cd /d "%~dp0"
node --version >nul 2>nul
if errorlevel 1 goto nonode
echo Building the Android app ...
node scripts\build-apk.js %*
if errorlevel 1 goto fail
echo.
echo Done. The APK is in the dist folder.
pause
exit /b 0
:nonode
echo Node.js 18 or newer is required: https://nodejs.org
pause
exit /b 1
:fail
echo.
echo Build failed. Read the messages above.
pause
exit /b 1
