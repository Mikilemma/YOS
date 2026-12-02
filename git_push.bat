@echo off
REM YOS Git Push to GitHub Script
REM Uses Portable Git to push YOS repository

setlocal enabledelayedexpansion

cd /d c:\Users\marko\Desktop\YOS

echo.
echo ========================================
echo YOS Git Push to GitHub
echo ========================================
echo.
echo Repository: https://github.com/Mikilemma/yos
echo Branch: main
echo.
echo IMPORTANT: You need a GitHub Personal Access Token
echo.
echo To create one:
echo 1. Go to https://github.com/settings/tokens
echo 2. Click "Generate new token (classic)"
echo 3. Select "repo" scope
echo 4. Copy the token
echo.
echo When prompted:
echo - Username: Mikilemma
echo - Password: Paste your Personal Access Token
echo.
pause

echo.
echo Pushing to GitHub...
echo.

"C:\Users\marko\Downloads\PortableGit\cmd\git.exe" push -u origin main

if %ERRORLEVEL% EQU 0 (
    echo.
    echo ========================================
    echo SUCCESS!
    echo ========================================
    echo.
    echo Your repository is now at:
    echo https://github.com/Mikilemma/yos
    echo.
    echo Next steps for Render deployment:
    echo 1. Go to https://render.com
    echo 2. Sign in with GitHub
    echo 3. Click "New +" ^> "Web Service"
    echo 4. Select the yos repository
    echo 5. Configure:
    echo    - Name: yos-demo
    echo    - Runtime: Node
    echo    - Build Command: bash scripts/render-build.sh
    echo    - Start Command: cd yos-core ^&^& node dist/src/server.js
    echo 6. Click "Create Web Service"
    echo.
    echo Your app will be live at: https://yos-demo.onrender.com
    echo.
) else (
    echo.
    echo ========================================
    echo ERROR: Push failed
    echo ========================================
    echo.
    echo Troubleshooting:
    echo - Make sure you have a GitHub account
    echo - Create a Personal Access Token at https://github.com/settings/tokens
    echo - Use the token as your password (not your GitHub password)
    echo - Make sure the token has "repo" scope
    echo.
)

pause
