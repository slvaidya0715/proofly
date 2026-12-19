# One-command live demo launcher for PODFlow (Backend + Seeded DB + Frontend)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Host "Creating Python virtual environment..." -ForegroundColor Cyan
    python -m venv (Join-Path $BackendDir ".venv")
    & $VenvPython -m pip install --upgrade pip
    & $VenvPython -m pip install -e "$BackendDir[dev]"
}

Write-Host "Seeding realistic PODFlow demo data (idempotent)..." -ForegroundColor Cyan
Push-Location $BackendDir
$env:APP_ENV = "development"
$env:AUTO_SEED_DEMO = "true"
$env:DATABASE_URL = "sqlite:///./podflow_demo.db"
$env:CORS_ORIGINS = "http://localhost:3000"
& $VenvPython -m app.seed_demo
Pop-Location

Write-Host "Starting FastAPI Backend on http://localhost:8000 ..." -ForegroundColor Green
Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-Command",
    "Set-Location '$BackendDir'; `$env:APP_ENV='development'; `$env:AUTO_SEED_DEMO='true'; `$env:DATABASE_URL='sqlite:///./podflow_demo.db'; `$env:CORS_ORIGINS='http://localhost:3000'; & '$VenvPython' -m uvicorn app.main:app --host 0.0.0.0 --port 8000"
)

Write-Host "Starting Next.js Frontend on http://localhost:3000 ..." -ForegroundColor Green
Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-Command",
    "Set-Location '$FrontendDir'; `$env:NEXT_PUBLIC_API_BASE_URL='http://localhost:8000/api/v1'; npm run dev"
)

Write-Host ""
Write-Host "PODFlow Live Demo URLs:" -ForegroundColor Yellow
Write-Host "  Console Login : http://localhost:3000/login  (owner@apexfreight.in / password123)"
Write-Host "  Driver Portal : http://localhost:3000/upload/pod_demo_lr08412"
Write-Host "  Customer Pack : http://localhost:3000/share/share_demo_bharat_dec"
Write-Host "  API Docs      : http://localhost:8000/docs"
