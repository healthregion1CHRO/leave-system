# ขึ้นระบบจริงในคำสั่งเดียว: ทดสอบ → push GitHub → clasp push → deploy ลิงก์ /exec เดิม → ตรวจลิงก์
# ใช้: powershell -ExecutionPolicy Bypass -File tools\deploy.ps1
# ต้องมี .clasp.json (ไม่ขึ้น git) ที่ root: {"scriptId":"...","rootDir":"apps-script"} และ clasp login แล้ว
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$ExecId = 'AKfycbz70ZQu82yUXBkx9_Fj3JG7G1m5uKeP3uPG_l-a2OvMEWn90ELg0vQcr7xcDiW7zgczew'
$ExecUrl = "https://script.google.com/macros/s/$ExecId/exec"
$PagesUrl = 'https://healthregion1chro.github.io/leave-system/'

if (-not (Test-Path .clasp.json)) { throw 'ไม่พบ .clasp.json' }

Write-Host '== 1) ทดสอบ' -ForegroundColor Cyan
$t = powershell -ExecutionPolicy Bypass -File tests\run-tests.ps1 2>&1
if (-not ($t -match 'ผ่านทั้งหมด')) { $t | Select-Object -Last 30; throw 'ทดสอบไม่ผ่าน: ยกเลิกการขึ้นระบบ' }
Write-Host 'ผ่านทั้งหมด'

Write-Host '== 2) push GitHub' -ForegroundColor Cyan
if (git status --porcelain -- apps-script) { throw 'มีไฟล์ใน apps-script ที่ยังไม่ commit — commit ก่อน' }
git push origin main
if ($LASTEXITCODE) { throw 'git push ไม่สำเร็จ' }
$sha = (git rev-parse --short HEAD).Trim()
$msg = (git log -1 --format=%s).Trim()

Write-Host '== 3) clasp push' -ForegroundColor Cyan
clasp push -f
if ($LASTEXITCODE) { throw 'clasp push ไม่สำเร็จ' }

Write-Host '== 4) deploy ลิงก์ /exec เดิม' -ForegroundColor Cyan
$desc = ("GitHub main $sha " + $msg)
if ($desc.Length -gt 90) { $desc = $desc.Substring(0, 90) }
clasp deploy -i $ExecId -d $desc
if ($LASTEXITCODE) { throw 'clasp deploy ไม่สำเร็จ' }

Write-Host '== 5) ตรวจลิงก์ /exec' -ForegroundColor Cyan
$r = Invoke-WebRequest -Uri $ExecUrl -Method Post -ContentType 'text/plain;charset=utf-8' -Body '{"fn":"updateStatus","args":[]}' -UseBasicParsing
Write-Host $r.Content
if ($r.Content -match 'ไม่รู้จักคำสั่ง') { throw 'ลิงก์ /exec ยังเป็นโค้ดเก่า' }

Write-Host ''
Write-Host "ขึ้นระบบจริงแล้ว: $sha" -ForegroundColor Green
Write-Host "หน้าเว็บ (GitHub Pages): $PagesUrl"
Write-Host "ระบบจริง (/exec): $ExecUrl"
