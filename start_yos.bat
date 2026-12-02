@echo off
setlocal

title YAFRA Operating System (YOS) - Launcher
color 0A

echo ===============================================================================
echo                YAFRA ENGINEERING SOLUTIONS PLC - ADDIS ABABA
echo                  YAFRA OPERATING SYSTEM (YOS) - VERSION 1.0.0
echo ===============================================================================
echo.

set "YOS_DIR=%~dp0"
set "CORE_DIR=%YOS_DIR%yos-core"
set "WEB_DIR=%YOS_DIR%yos-web"
set "NODE_EXE="
set "DATABASE_URL="
set "SEED_DATABASE="

echo [*] Checking Node.js and npm...
for /f "delims=" %%i in ('where node.exe 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%i"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE_EXE goto node_missing

for %%i in ("%NODE_EXE%") do set "NODE_HOME=%%~dpi"
set "PATH=%NODE_HOME%;%PATH%"
where npm.cmd >nul 2>nul
if errorlevel 1 goto npm_missing

for /f "delims=" %%i in ('node -v') do set "NODE_VERSION=%%i"
for /f "tokens=1 delims=." %%i in ('node -p "process.versions.node"') do set "NODE_MAJOR=%%i"
if %NODE_MAJOR% LSS 18 goto node_version_old
for /f "delims=" %%i in ('npm.cmd --version') do set "NPM_VERSION=%%i"
echo [OK] Node.js %NODE_VERSION% and npm %NPM_VERSION% are ready.
echo.

echo [*] Checking for an existing healthy YOS instance...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$api = try { Invoke-RestMethod -Uri 'http://localhost:3001/api/health' -TimeoutSec 3 } catch { $null }; if ($api.status -ne 'HEALTHY' -or $api.system -notlike '*YAFRA*') { exit 1 }; foreach ($port in @(3000,3002)) { try { $web = Invoke-WebRequest -UseBasicParsing -Uri ('http://localhost:' + $port + '/') -TimeoutSec 3; if ($web.StatusCode -eq 200 -and $web.Content -match '<title>.*YOS.*YAFRA') { exit 0 } } catch {} }; exit 1"
if errorlevel 1 goto check_startup_ports
echo [OK] A healthy YOS API and portal are already running.
set "RUNNING_YOS_URL=http://localhost:3000"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $web = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3000/' -TimeoutSec 3; if ($web.StatusCode -eq 200 -and $web.Content -match '<title>.*YOS.*YAFRA') { exit 0 } } catch {}; exit 1"
if errorlevel 1 set "RUNNING_YOS_URL=http://localhost:3002"
goto existing_yos_running

:check_startup_ports
echo [*] Checking that ports 3000 and 3001 are available...
powershell -NoProfile -Command "$ports = Get-NetTCPConnection -State Listen -LocalPort 3000,3001 -ErrorAction SilentlyContinue; if ($ports) { $ports | Select-Object -ExpandProperty LocalPort -Unique; exit 1 }; exit 0"
if errorlevel 1 goto ports_in_use

echo -------------------------------------------------------------------------------
echo Select Database Mode:
echo   [1] Local SQLite (recommended for a standalone laptop)
echo   [2] MySQL (requires an existing MySQL server and database)
echo -------------------------------------------------------------------------------
set /p "DB_CHOICE=Enter selection [1 or 2] (Default 1): "
if "%DB_CHOICE%"=="" goto sqlite_mode
if "%DB_CHOICE%"=="1" goto sqlite_mode
if "%DB_CHOICE%"=="2" goto mysql_mode
echo [ERROR] Please enter 1 or 2.
goto failed

:sqlite_mode
set "DATABASE_URL=file:./yos_dev.db"
set "PRISMA_SCHEMA=prisma\schema.prisma"
if not exist "%CORE_DIR%\prisma\yos_dev.db" set "SEED_DATABASE=1"
echo.
echo [*] Using local SQLite database: yos-core\prisma\yos_dev.db
goto database_selected

:mysql_mode
echo.
set /p "DATABASE_URL=Enter the MySQL connection URL: "
if not defined DATABASE_URL goto mysql_url_missing
set "PRISMA_SCHEMA=prisma\schema.mysql.prisma"
echo.
echo Only seed an empty database. Seeding initializes demo accounts and default workflows.
echo Skip seeding only when this MySQL database already has YOS data.
set /p "SEED_MYSQL=Is this an empty database that should be seeded? [y/N]: "
if /I "%SEED_MYSQL%"=="Y" set "SEED_DATABASE=1"
goto database_selected

:database_selected
if not exist "%CORE_DIR%\package-lock.json" goto core_lock_missing
if not exist "%WEB_DIR%\package-lock.json" goto web_lock_missing

echo.
echo [*] Checking backend dependencies...
if exist "%CORE_DIR%\node_modules\.bin\prisma.cmd" goto core_dependencies_ready
pushd "%CORE_DIR%"
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto dependency_install_failed
popd
:core_dependencies_ready

echo [*] Checking frontend dependencies...
if exist "%WEB_DIR%\node_modules\.bin\next.cmd" goto web_dependencies_ready
pushd "%WEB_DIR%"
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto dependency_install_failed
popd
:web_dependencies_ready

echo.
echo [*] Preparing database schema...
pushd "%CORE_DIR%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$generated = Join-Path (Get-Location) 'node_modules\.prisma\client\schema.prisma'; $source = Join-Path (Get-Location) '%PRISMA_SCHEMA%'; if (-not (Test-Path $generated)) { exit 1 }; $normalize = { param($file) $text = [IO.File]::ReadAllText($file); $out = [Text.StringBuilder]::new(); $quoted = $false; $escaped = $false; $comment = $false; for ($i = 0; $i -lt $text.Length; $i++) { $ch = $text[$i]; if ($comment) { if ($ch -eq [char]10 -or $ch -eq [char]13) { $comment = $false; [void]$out.Append($ch) }; continue }; if ($quoted) { [void]$out.Append($ch); if ($escaped) { $escaped = $false } elseif ($ch -eq [char]92) { $escaped = $true } elseif ($ch -eq [char]34) { $quoted = $false }; continue }; if ($ch -eq [char]34) { $quoted = $true; [void]$out.Append($ch); continue }; if ($ch -eq [char]47 -and $i + 1 -lt $text.Length -and $text[$i + 1] -eq [char]47) { $comment = $true; $i++; continue }; [void]$out.Append($ch) }; $schema = $out.ToString(); $formatPattern = '\x22(?:\\.|[^\x22\\])*\x22|\s+'; [regex]::Replace($schema, $formatPattern, { param($match) if ($match.Value[0] -eq [char]34) { return $match.Value }; return '' }) }; if ((& $normalize $generated) -ceq (& $normalize $source)) { exit 0 }; exit 1"
if errorlevel 1 goto prisma_client_generate
echo [OK] Generated Prisma Client matches the selected schema.
goto prisma_client_ready
:prisma_client_generate
echo [*] Prisma schema changed or generated client is missing; generating client...
call npx.cmd prisma generate --schema "%PRISMA_SCHEMA%"
if errorlevel 1 goto prisma_failed
:prisma_client_ready
call npx.cmd prisma db push --schema "%PRISMA_SCHEMA%"
if errorlevel 1 goto prisma_failed
if defined SEED_DATABASE (
    echo [*] Seeding initial YOS demo data...
    call npm.cmd run prisma:seed
    if errorlevel 1 goto seed_failed
)
call npm.cmd run build
if errorlevel 1 goto core_build_failed
popd

echo.
echo [*] Building the web portal...
set "NEXT_PUBLIC_API_URL=http://localhost:3001/api"
pushd "%WEB_DIR%"
call npm.cmd run build
if errorlevel 1 goto web_build_failed
popd

echo.
echo [*] Starting YOS Core API and Web Portal...
start "YOS Core API (Port 3001)" /D "%CORE_DIR%" cmd /k "npm.cmd start"
start "YOS Web Portal (Port 3000)" /D "%WEB_DIR%" cmd /k "npm.cmd start"

echo [*] Waiting for the API and web portal to become ready...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference = 'Stop'; $limit = (Get-Date).AddSeconds(90); do { try { $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3001/api/health' -TimeoutSec 3; if ($response.StatusCode -eq 200) { exit 0 } } catch { Start-Sleep -Seconds 2 } } while ((Get-Date) -lt $limit); exit 1"
if errorlevel 1 goto api_start_failed
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference = 'Stop'; $limit = (Get-Date).AddSeconds(90); do { try { $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3000/' -TimeoutSec 3; if ($response.StatusCode -eq 200) { exit 0 } } catch { Start-Sleep -Seconds 2 } } while ((Get-Date) -lt $limit); exit 1"
if errorlevel 1 goto web_start_failed

echo.
echo [SUCCESS] YOS is running:
echo   Web Portal: http://localhost:3000
echo   API Health: http://localhost:3001/api/health
echo.
echo Keep both YOS service windows open while using the system.
echo Close those windows to stop the services.
start "" http://localhost:3000
pause
exit /b 0

:existing_yos_running
echo The existing YOS services are ready; opening %RUNNING_YOS_URL%.
start "" "%RUNNING_YOS_URL%"
echo.
echo Keep the existing YOS service windows open while using the system.
pause
exit /b 0
:node_missing
echo [ERROR] Node.js 18 or newer was not found.
echo         Install the Node.js LTS release, then run this launcher again.
goto failed

:npm_missing
echo [ERROR] npm.cmd was not found beside Node.js or on PATH.
echo         Repair the Node.js installation and try again.
goto failed

:node_version_old
echo [ERROR] Node.js 18 or newer is required. Detected: %NODE_VERSION%
goto failed

:mysql_url_missing
echo [ERROR] A MySQL connection URL is required for MySQL mode.
goto failed

:core_lock_missing
echo [ERROR] Backend package-lock.json is missing.
goto failed

:web_lock_missing
echo [ERROR] Frontend package-lock.json is missing.
goto failed

:dependency_install_failed
echo [ERROR] npm dependency installation failed. Check the service window output.
goto failed

:prisma_failed
echo [ERROR] Prisma database preparation failed. Check the connection and schema output.
echo If Prisma reports EPERM while renaming the query engine, close any YOS or Node.js process using this project and retry.
goto failed

:seed_failed
echo [ERROR] Initial data seeding failed. The schema may be ready; resolve the error before restarting.
goto failed

:core_build_failed
echo [ERROR] Backend build failed.
goto failed

:web_build_failed
echo [ERROR] Frontend build failed.
goto failed

:ports_in_use
echo [ERROR] Port 3000 or 3001 is already in use.
echo         Close the existing service using that port, then run this launcher again.
goto failed

:api_start_failed
echo [ERROR] The API did not become ready. Review the YOS Core API window.
goto failed

:web_start_failed
echo [ERROR] The web portal did not become ready. Review the YOS Web Portal window.
goto failed

:failed
echo.
pause
exit /b 1
