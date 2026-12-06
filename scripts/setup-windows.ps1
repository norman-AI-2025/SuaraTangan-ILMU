$ErrorActionPreference = 'Stop'
Set-Location (Resolve-Path (Join-Path $PSScriptRoot '..'))
if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) { throw 'Install Node.js 20+ from https://nodejs.org/ and reopen PowerShell.' }
if ([int]((node --version).TrimStart('v').Split('.')[0]) -lt 20) { throw 'Node.js 20+ is required.' }
if (-not (Get-Command py -ErrorAction SilentlyContinue)) { throw 'Install Python 3.12 from https://www.python.org/downloads/ and enable the Python launcher.' }
& py -3.12 --version
if ($LASTEXITCODE -ne 0) { throw 'Python 3.12 is required.' }
if (-not (Test-Path 'ml/.venv/Scripts/python.exe')) { & py -3.12 -m venv ml/.venv; if ($LASTEXITCODE -ne 0) { throw 'Could not create Python environment.' } }
& ml/.venv/Scripts/python.exe -m pip install -r ml/requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'Python dependency installation failed.' }
& npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'Node dependency installation failed.' }
Write-Host 'Starting the app; your browser will open when the local server is ready.'
Start-Job -ScriptBlock {
  for ($attempt = 0; $attempt -lt 120; $attempt++) {
    try {
      Invoke-WebRequest -Uri 'http://127.0.0.1:5173/frontend-design-ILMU/' -UseBasicParsing -TimeoutSec 2 | Out-Null
      Start-Process 'http://127.0.0.1:5173/frontend-design-ILMU/'
      break
    } catch { Start-Sleep -Seconds 1 }
  }
} | Out-Null
& npm.cmd run dev
