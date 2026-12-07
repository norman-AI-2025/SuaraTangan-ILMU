$ErrorActionPreference = 'Stop'

function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + $env:Path
}
function Install-Package($id) {
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    throw "WinGet is needed to install $id. Install or update App Installer from Microsoft, then retry."
  }
  Write-Host "Installing $id with WinGet. Approve any system or license prompts."
  & winget install --id $id --exact --source winget
  if ($LASTEXITCODE -ne 0) { throw "Installation of $id failed. Review the WinGet output above." }
  Refresh-Path
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Install-Package 'Git.Git' }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Install-Package 'OpenJS.NodeJS.LTS' }
elseif ([int]((node --version).TrimStart('v').Split('.')[0]) -lt 20) {
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    throw 'Install Node.js 20+ from https://nodejs.org/ and reopen PowerShell.'
  }
  & winget upgrade --id OpenJS.NodeJS.LTS --exact --source winget
  if ($LASTEXITCODE -ne 0) { throw 'Node.js 20+ upgrade failed.' }
  Refresh-Path
}
if (-not (Get-Command py -ErrorAction SilentlyContinue)) { Install-Package 'Python.Python.3.12' }
else {
  $pythonReady = $false
  try {
    & py -3.12 --version *> $null
    $pythonReady = $LASTEXITCODE -eq 0
  } catch { $pythonReady = $false }
  if (-not $pythonReady) { Install-Package 'Python.Python.3.12' }
}
Refresh-Path
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'Git is not available after installation. Restart PowerShell and retry.' }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js is not available after installation. Restart PowerShell and retry.' }
if (-not (Get-Command py -ErrorAction SilentlyContinue)) { throw 'Python launcher is not available after installation. Restart PowerShell and retry.' }

if (Test-Path 'scripts/setup-windows.ps1') {
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'scripts/setup-windows.ps1'
  if ($LASTEXITCODE -ne 0) { throw 'Local setup failed. Review the error above.' }
} else {
  $repo = Join-Path $env:USERPROFILE 'SuaraTangan-ILMU'
  $setup = Join-Path $repo 'scripts/setup-windows.ps1'
  if (-not (Test-Path $repo)) {
    & git clone https://github.com/norman-AI-2025/SuaraTangan-ILMU.git $repo
    if ($LASTEXITCODE -ne 0) { throw 'Git clone failed.' }
  } elseif (-not (Test-Path $setup)) {
    throw 'SuaraTangan-ILMU exists but is not a complete clone. Inspect the folder before retrying.'
  } else {
    & git -C $repo pull --ff-only
    if ($LASTEXITCODE -ne 0) { throw 'Could not update the existing clone. Review the Git error above.' }
  }
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $setup
  if ($LASTEXITCODE -ne 0) { throw 'Local setup failed. Review the error above.' }
}
