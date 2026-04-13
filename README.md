# Prosperity 4 Unified Backtesting Environment

A single-command local development environment for **IMC Prosperity 4** that supports three backtesting engines, automatic log conversion, and browser-based visualization.

> **One script. Three engines. Full visualization.**

## What This Does

This project gives you a unified PowerShell wrapper (`run_backtest.ps1`) that can execute your trading algorithm through any of three different simulation backends, then automatically launch the appropriate visualizer dashboard in your browser.

| Engine | Flag | What It Does | Visualizer |
|--------|------|-------------|------------|
| **Standard** | `-Engine normal` | Deterministic historical replay via `prosperity4btx` | [ft-frank/my_visualiser](https://github.com/ft-frank/my_visualiser) (P4-calibrated) |
| **OOP** | `-Engine oop` | Object-oriented backtester via `kevin-fu1` | Console output |
| **Monte Carlo** | `-Engine mcbt` | Rust-powered stochastic simulation (100–1000 sessions) | Built-in Monte Carlo dashboard |

## Prerequisites

| Requirement | Version | Check |
|-------------|---------|-------|
| **Python** | 3.9+ | `python --version` |
| **Node.js / npm** | 18+ | `node --version` |
| **Rust / Cargo** | Latest stable | `rustc --version` |
| **Git** | Any | `git --version` |

### Installing Rust (if not already installed)

```powershell
# Download and install Rust via rustup
Invoke-WebRequest -Uri "https://win.rustup.rs" -OutFile "rustup-init.exe"
.\rustup-init.exe -y
# Restart your terminal after installation
```

## Quick Start

### 1. Clone and Set Up

```powershell
git clone https://github.com/YourUsername/prosperity4-backtester.git
cd prosperity4-backtester
.\setup.ps1
```

The `setup.ps1` script will:
- Install `prosperity4btx` globally via pip
- Install the Monte Carlo backtester (`prosperity4mcbt`) as an editable package
- Run `npm install` in both visualizer directories
- Clone the required sub-repositories (if not already present)

### 2. Run Your First Backtest

```powershell
# Standard deterministic backtest (opens P4 visualizer in browser)
.\run_backtest.ps1 .\algo_template.py -Round 0 -Engine normal

# OOP backtester (console output)
.\run_backtest.ps1 .\algo_template.py -Round 0 -Engine oop

# Monte Carlo simulation (opens MC dashboard in browser)
.\run_backtest.ps1 .\algo_template.py -Round 0 -Engine mcbt
```

### 3. View Results

- **Normal engine**: Upload `run_p4.log` into the visualizer that opens automatically
- **OOP engine**: Results are printed to console and saved in `imc-prosperity-4-backtester/backtests/`
- **MCBT engine**: Dashboard loads automatically at `http://localhost:5173/`

## Project Structure

```
prosperity4-backtester/
├── algo_template.py              # Your trading algorithm (edit this!)
├── datamodel.py                  # Official IMC Prosperity data model
├── run_backtest.ps1              # Unified runner script
├── convert_log.py                # P3→P4 log format converter
├── setup.ps1                     # One-time setup script
├── imc-prosperity-3-visualizer/  # P4-calibrated standard visualizer
├── imc-prosperity-4-backtester/  # OOP backtester (kevin-fu1)
└── chrispyroberts-imc-prosperity-4/  # Rust Monte Carlo engine
    ├── backtester/               # Python CLI + dashboard builder
    ├── rust_simulator/           # Rust simulation engine
    ├── visualizer/               # Monte Carlo dashboard frontend
    └── data/                     # Tutorial-round CSV data
```

## Writing Your Algorithm

Edit `algo_template.py`. Your algorithm must expose the standard Prosperity interface:

```python
class Trader:
    def run(self, state: TradingState) -> tuple[dict[str, list[Order]], int, str]:
        orders = {}
        conversions = 0
        trader_data = ""

        # Your strategy logic here

        return orders, conversions, trader_data
```

The `datamodel.py` file provides all the official types (`TradingState`, `Order`, `OrderDepth`, etc.) for full IDE autocompletion.

## Engine Details

### Standard (`-Engine normal`)
Uses `prosperity4btx` — a direct port of [jmerle's Prosperity 3 backtester](https://github.com/jmerle/imc-prosperity-3-backtester). Replays historical order book data tick-by-tick. The output log is automatically converted from P3 format to P4 submission format (`run_p4.log`) for compatibility with the updated visualizer.

### OOP (`-Engine oop`)
Uses [kevin-fu1's OOP backtester](https://github.com/kevin-fu1/imc-prosperity-4-backtester). A restructured execution loop with object-oriented design. Output is saved to the `imc-prosperity-4-backtester/backtests/` directory.

### Monte Carlo (`-Engine mcbt`)
Uses [chrispyroberts' Rust-backed Monte Carlo engine](https://github.com/chrispyroberts/imc-prosperity-4). Instead of replaying exact historical data, it generates synthetic market conditions calibrated from tutorial-round statistics. Runs 100 independent sessions by default and produces statistical distributions of PnL.

CLI presets:
```powershell
# Quick (default): 100 sessions, 10 path traces
.\run_backtest.ps1 .\algo_template.py -Engine mcbt

# Custom: override session count
prosperity4mcbt your_algo.py --sessions 500 --sample-sessions 50 --out run_mcbt\dashboard.json
```

## Troubleshooting

### "Port already in use"
Close any existing Node.js terminal windows. The script automatically kills stale processes, but if you see port conflicts:
```powershell
Get-Process -Name node | Stop-Process -Force
```

### "ModuleNotFoundError: No module named 'prosperity4mcbt'"
Re-run the setup script or manually reinstall:
```powershell
pip install -e chrispyroberts-imc-prosperity-4\backtester
```

### Rust compilation errors
Ensure Rust is installed and in your PATH:
```powershell
$env:PATH += ";$env:USERPROFILE\.cargo\bin"
rustc --version
```

## Attribution

This project integrates and wraps the following open-source tools:

- **Standard Backtester**: [jmerle/imc-prosperity-3-backtester](https://github.com/jmerle/imc-prosperity-3-backtester) (via `prosperity4btx`)
- **P4 Visualizer**: [ft-frank/my_visualiser](https://github.com/ft-frank/my_visualiser)
- **OOP Backtester**: [kevin-fu1/imc-prosperity-4-backtester](https://github.com/kevin-fu1/imc-prosperity-4-backtester)
- **Monte Carlo Engine**: [chrispyroberts/imc-prosperity-4](https://github.com/chrispyroberts/imc-prosperity-4)

## License

This wrapper is provided as-is for educational purposes. Individual components retain their original licenses. See each subdirectory for details.
