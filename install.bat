@echo off
setlocal enabledelayedexpansion

echo ==========================================
echo       Omni CLI Setup Installer
echo ==========================================
echo.

:: Check for Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo Node.js was not found on your system.
    echo Omni CLI requires Node.js to run.
    echo.
    choice /M "Would you like to install Node.js automatically using winget?"
    if !errorlevel! equ 1 (
        echo.
        echo Installing Node.js...
        winget install OpenJS.NodeJS --silent --accept-source-agreements --accept-package-agreements
        if !errorlevel! neq 0 (
            echo.
            echo [ERROR] Failed to install Node.js automatically.
            echo Please download and install Node.js manually from https://nodejs.org/
            pause
            exit /b 1
        )
        echo.
        echo Node.js installed successfully! Please restart this terminal window and run this installer again.
        pause
        exit /b 0
    ) else (
        echo Please install Node.js manually from https://nodejs.org/ and run this setup script again.
        pause
        exit /b 1
    )
)

:: ========================================================
:: CONFIGURATION: Change this URL to your GitHub Repository
:: ========================================================
set REPO_URL=https://github.com/procoderhamza/cli
:: ========================================================


echo Setting up Omni CLI from repository: %REPO_URL%
echo.

:: Create temporary PowerShell script to handle download and installation
set TEMP_PS1=%TEMP%\omni_install.ps1

echo $repoUrl = '%REPO_URL%' > "%TEMP_PS1%"
echo $zipUrl = "$repoUrl/archive/refs/heads/main.zip" >> "%TEMP_PS1%"
echo $installDir = "$env:APPDATA\omni-cli" >> "%TEMP_PS1%"
echo Write-Host 'Cleaning up old installation folder...' -ForegroundColor Cyan >> "%TEMP_PS1%"
echo if (Test-Path $installDir) { Remove-Item -Recurse -Force $installDir } >> "%TEMP_PS1%"
echo New-Item -ItemType Directory -Path $installDir ^| Out-Null >> "%TEMP_PS1%"
echo $zipPath = "$installDir\omni.zip" >> "%TEMP_PS1%"
echo Write-Host "Downloading latest source from $zipUrl ..." -ForegroundColor Cyan >> "%TEMP_PS1%"
echo try { >> "%TEMP_PS1%"
echo     Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath >> "%TEMP_PS1%"
echo } catch { >> "%TEMP_PS1%"
echo     # Fallback to master if main doesn't exist >> "%TEMP_PS1%"
echo     $zipUrl = "$repoUrl/archive/refs/heads/master.zip" >> "%TEMP_PS1%"
echo     Write-Host "Main branch download failed, trying master branch from $zipUrl ..." -ForegroundColor Cyan >> "%TEMP_PS1%"
echo     Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath >> "%TEMP_PS1%"
echo } >> "%TEMP_PS1%"
echo Write-Host 'Extracting files...' -ForegroundColor Cyan >> "%TEMP_PS1%"
echo Expand-Archive -Path $zipPath -DestinationPath $installDir >> "%TEMP_PS1%"
echo Remove-Item $zipPath >> "%TEMP_PS1%"
echo $extractedDir = Get-ChildItem -Path $installDir -Directory ^| Select-Object -First 1 >> "%TEMP_PS1%"
echo if (-not $extractedDir) { >> "%TEMP_PS1%"
echo     Write-Host 'Error: Extraction failed, source folder not found!' -ForegroundColor Red >> "%TEMP_PS1%"
echo     exit 1 >> "%TEMP_PS1%"
echo } >> "%TEMP_PS1%"
echo Write-Host "Installing dependencies in $($extractedDir.FullName)..." -ForegroundColor Cyan >> "%TEMP_PS1%"
echo Set-Location $extractedDir.FullName >> "%TEMP_PS1%"
echo cmd /c npm install >> "%TEMP_PS1%"
echo Write-Host 'Linking CLI globally...' -ForegroundColor Cyan >> "%TEMP_PS1%"
echo cmd /c npm link >> "%TEMP_PS1%"
echo Write-Host 'Omni CLI linked successfully!' -ForegroundColor Green >> "%TEMP_PS1%"

:: Run the temporary PowerShell script
powershell -NoProfile -ExecutionPolicy Bypass -File "%TEMP_PS1%"
set PS_EXIT_CODE=%errorlevel%

:: Delete temporary PowerShell script
del "%TEMP_PS1%" 2>nul

if %PS_EXIT_CODE% neq 0 (
    echo.
    echo [ERROR] Installation failed. Please check the logs above.
    pause
    exit /b 1
)

echo.
echo ==========================================
echo   Omni CLI Setup Completed Successfully!
echo ==========================================
echo.
echo We will now run "omni config" to set up your Gemini API Key.
echo.
pause

cmd /c omni config

echo.
echo All set! You can now use the "omni" command anywhere in your terminal.
echo Try running: omni ask "hello"
echo.
pause
