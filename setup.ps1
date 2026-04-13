# One-time setup script for Prosperity 4 Unified Backtesting Environment
# Run this after cloning the repository.

Write-Host "=== Prosperity 4 Backtester Setup ===" -ForegroundColor Cyan
Write-Host ""

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition

# Add cargo to PATH
$env:PATH += ";$env:USERPROFILE\.cargo\bin"

# --- Check prerequisites ---
Write-Host "[1/6] Checking prerequisites..." -ForegroundColor Yellow

$missing = @()
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { $missing += "Python" }
if (-not (Get-Command node -ErrorAction SilentlyContinue))   { $missing += "Node.js" }
if (-not (Get-Command npm -ErrorAction SilentlyContinue))    { $missing += "npm" }
if (-not (Get-Command git -ErrorAction SilentlyContinue))    { $missing += "Git" }

# Check for Rust in cargo bin dir
$rustcPath = Join-Path $env:USERPROFILE ".cargo\bin\rustc.exe"
if (-not (Test-Path $rustcPath)) {
    if (-not (Get-Command rustc -ErrorAction SilentlyContinue)) {
        $missing += "Rust (install via https://rustup.rs)"
    }
}

if ($missing.Count -gt 0) {
    Write-Host "  MISSING: $($missing -join ', ')" -ForegroundColor Red
    Write-Host "  Please install the missing tools and re-run this script." -ForegroundColor Red
    exit 1
}
Write-Host "  All prerequisites found!" -ForegroundColor Green

# --- Clone sub-repositories if not present ---
Write-Host "[2/6] Checking sub-repositories..." -ForegroundColor Yellow

$visDir = Join-Path $ScriptDir "imc-prosperity-3-visualizer"
if (-not (Test-Path $visDir)) {
    Write-Host "  Cloning ft-frank/my_visualiser..." -ForegroundColor Gray
    git clone https://github.com/ft-frank/my_visualiser $visDir
} else {
    Write-Host "  imc-prosperity-3-visualizer already present." -ForegroundColor Gray
}

$oopDir = Join-Path $ScriptDir "imc-prosperity-4-backtester"
if (-not (Test-Path $oopDir)) {
    Write-Host "  Cloning kevin-fu1/imc-prosperity-4-backtester..." -ForegroundColor Gray
    git clone https://github.com/kevin-fu1/imc-prosperity-4-backtester $oopDir
} else {
    Write-Host "  imc-prosperity-4-backtester already present." -ForegroundColor Gray
}

$mcbtDir = Join-Path $ScriptDir "chrispyroberts-imc-prosperity-4"
if (-not (Test-Path $mcbtDir)) {
    Write-Host "  Cloning chrispyroberts/imc-prosperity-4..." -ForegroundColor Gray
    git clone https://github.com/chrispyroberts/imc-prosperity-4 $mcbtDir
} else {
    Write-Host "  chrispyroberts-imc-prosperity-4 already present." -ForegroundColor Gray
}

# --- Install Python packages ---
Write-Host "[3/6] Installing Python packages..." -ForegroundColor Yellow

Write-Host "  Installing prosperity4btx (standard backtester)..." -ForegroundColor Gray
python -m pip install -U prosperity4btx

Write-Host "  Installing prosperity4mcbt (Monte Carlo backtester)..." -ForegroundColor Gray
$mcbtBacktester = Join-Path $mcbtDir "backtester"
python -m pip install -e $mcbtBacktester

# --- Install visualizer npm dependencies ---
Write-Host "[4/6] Installing standard visualizer dependencies..." -ForegroundColor Yellow
Set-Location $visDir
npm install
Set-Location $ScriptDir

Write-Host "[5/6] Installing Monte Carlo visualizer dependencies..." -ForegroundColor Yellow
$mcbtVisDir = Join-Path $mcbtDir "visualizer"
Set-Location $mcbtVisDir
npm install
Set-Location $ScriptDir

# --- Done ---
Write-Host "[6/6] Setup complete!" -ForegroundColor Green
Write-Host ""
Write-Host "You're ready to go! Try running:" -ForegroundColor Cyan
Write-Host '  .\run_backtest.ps1 .\algo_template.py -Round 0 -Engine normal' -ForegroundColor White
Write-Host '  .\run_backtest.ps1 .\algo_template.py -Round 0 -Engine oop' -ForegroundColor White
Write-Host '  .\run_backtest.ps1 .\algo_template.py -Round 0 -Engine mcbt' -ForegroundColor White
Write-Host ""
