$ErrorActionPreference = 'Stop'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node.js 20+ first.' }
if (-not (Test-Path 'www/config.js')) { throw 'Missing www/config.js' }
npm install
npm run build:web
npm run desktop:build
Write-Host 'Windows installer is in .\release\'
