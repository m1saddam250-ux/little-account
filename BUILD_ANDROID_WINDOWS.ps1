$ErrorActionPreference = 'Stop'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node.js 20+ first.' }
npm install
if (-not (Test-Path 'android')) { npm run android:init }
npm run android:sync
npm run android:open
Write-Host 'In Android Studio: Build > Generate Signed Bundle / APK > APK.'
