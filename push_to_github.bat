@echo off
REM YOS Git Push Script
REM This script pushes the YOS repository to GitHub

cd /d c:\Users\marko\Desktop\YOS

echo.
echo ========================================
echo YOS Git Push to GitHub
echo ========================================
echo.
echo Repository: https://github.com/Mikilemma/yos
echo Branch: main
echo.
echo You will be prompted for authentication.
echo Use your GitHub username and Personal Access Token as password.
echo.
echo To create a Personal Access Token:
echo 1. Go to https://github.com/settings/tokens
echo 2. Click "Generate new token (classic)"
echo 3. Select "repo" scope
echo 4. Copy the token and paste it when prompted for password
echo.
pause

REM Push to GitHub
"C:\Users\marko\Downloads\PortableGit\bin\git.exe" push -u origin main

if %ERRORLEVEL% EQU 0 (
    echo.
    echo ========================================
    echo SUCCESS! Repository pushed to GitHub
    echo ========================================
    echo.
    echo Your repository is now at:
    echo https://github.com/Mikilemma/yos
    echo.
    echo Next steps:
    echo 1. Go to https://render.com
    echo 2. Sign in with GitHub
    echo 3. Create a new Web Service
    echo 4. Select the yos repository
    echo 5. Configure deployment settings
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
    echo - Use the token as your password when prompted
    echo.
)

pause
