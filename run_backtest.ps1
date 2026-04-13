param (
    [Parameter(Mandatory=$true)]
    [string]$AlgorithmPath,
    
    [Parameter(Mandatory=$false)]
    [string]$Round = "0",

    [Parameter(Mandatory=$false)]
    [ValidateSet("normal", "oop", "mcbt")]
    [string]$Engine = "normal"
)

# Define paths
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$LogFile = Join-Path $ScriptDir "run.log"
$P4LogFile = Join-Path $ScriptDir "run_p4.log"
$ConverterScript = Join-Path $ScriptDir "convert_log.py"

Write-Host "Running Backtest for Round $Round on $AlgorithmPath using Engine '$Engine'..." -ForegroundColor Cyan

$OldPath = $env:PATH
# Add rust cargo path explicitly just in case for global cmds
$env:PATH += ";$env:USERPROFILE\.cargo\bin"

try {
    if ($Engine -eq "normal") {
        Write-Host "Executing Standard (prosperity4btx)..." -ForegroundColor Yellow
        prosperity4btx $AlgorithmPath $Round --out $LogFile
        
        if ($LASTEXITCODE -ne 0) {
            Write-Host "Backtest failed. Check algorithm for errors." -ForegroundColor Red
            exit $LASTEXITCODE
        }
        
        Write-Host "Backtest completed. Log saved to $LogFile" -ForegroundColor Green

        # Convert P3 log to P4 submission format for the visualizer
        Write-Host "Converting log to Prosperity 4 format..." -ForegroundColor Yellow
        python $ConverterScript $LogFile $P4LogFile
        
        if ($LASTEXITCODE -ne 0) {
            Write-Host "Log conversion failed." -ForegroundColor Red
        } else {
            Write-Host "Converted log saved to $P4LogFile" -ForegroundColor Green
        }
        
        # Kill any existing node processes on visualizer ports to avoid port collisions
        Get-Process -Name node -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1

        $VisualizerDir = Join-Path $ScriptDir "imc-prosperity-3-visualizer"
        Write-Host "Starting Standard Visualizer Server..." -ForegroundColor Cyan
        
        Start-Process -FilePath "cmd.exe" -ArgumentList "/c cd /d `"$VisualizerDir`" && npm run dev" -WindowStyle Normal
        
        Write-Host "Waiting for the visualizer server to start..." -ForegroundColor Yellow
        Start-Sleep -Seconds 4
        Start-Process "http://localhost:5173/imc-prosperity-3-visualizer/"
        
        Write-Host "Done! Upload run_p4.log into the visualizer." -ForegroundColor Green
        
    } elseif ($Engine -eq "oop") {
        Write-Host "Executing OOP Backend (kevin-fu1)..." -ForegroundColor Yellow
        $OopDir = Join-Path $ScriptDir "imc-prosperity-4-backtester"
        $env:PYTHONPATH = "$OopDir"
        
        # kevin's runner
        python -m prosperity4bt $AlgorithmPath $Round
        
        if ($LASTEXITCODE -ne 0) {
            Write-Host "Backtest failed. Check algorithm for errors." -ForegroundColor Red
            exit $LASTEXITCODE
        }
        
        Write-Host "Backtest completed. Check the repository's output folder for logs." -ForegroundColor Green
        
    } elseif ($Engine -eq "mcbt") {
        Write-Host "Executing Rust Monte Carlo Backend (chrispyroberts)..." -ForegroundColor Yellow
        $McbtOut = Join-Path $ScriptDir "run_mcbt\dashboard.json"
        prosperity4mcbt $AlgorithmPath --quick --vis --out $McbtOut
        
        if ($LASTEXITCODE -ne 0) {
            Write-Host "Backtest failed. Check algorithm for errors." -ForegroundColor Red
            exit $LASTEXITCODE
        }

        Write-Host "Monte Carlo simulation complete!" -ForegroundColor Green

        # Kill any existing node processes to free ports
        Get-Process -Name node -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1

        # Start the MCBT visualizer frontend (the data server on 8001 was already started by --vis)
        $McbtVisDir = Join-Path $ScriptDir "chrispyroberts-imc-prosperity-4\visualizer"
        Write-Host "Starting Monte Carlo Visualizer frontend..." -ForegroundColor Cyan
        Start-Process -FilePath "cmd.exe" -ArgumentList "/c cd /d `"$McbtVisDir`" && npm run dev" -WindowStyle Normal
        
        Write-Host "Waiting for the visualizer to start..." -ForegroundColor Yellow
        Start-Sleep -Seconds 5
        Start-Process "http://localhost:5173/"
        
        Write-Host "Done! Monte Carlo dashboard is live." -ForegroundColor Green
    }
}
finally {
    $env:PATH = $OldPath
    if ($null -ne $env:PYTHONPATH) { Remove-Item Env:\PYTHONPATH }
    Set-Location $ScriptDir
}
