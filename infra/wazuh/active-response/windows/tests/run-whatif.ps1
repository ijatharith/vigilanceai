# Runs every Vigilance Windows action in -WhatIf mode and checks the commands it would run.
# Nothing on this machine is changed. Usage: powershell -NoProfile -File run-whatif.ps1
$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot '..\vigilance_ar.ps1'
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("vigilance-ar-test-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
$log = Join-Path $tmp 'ar.log'
$failures = 0

function New-Message($vigilance) {
    @{ version = 1; command = 'add'; parameters = @{ alert = @{ data = @{ vigilance = $vigilance } } } } | ConvertTo-Json -Depth 8 -Compress
}

function Test-Action($name, $action, $vigilance, [string[]]$expect, [string]$result = 'ok') {
    $out = (New-Message $vigilance) | & powershell -NoProfile -ExecutionPolicy Bypass -File $script -Action $action -WhatIf -LogPath $log -BaseDir $tmp 2>&1 | Out-String
    $entry = (Get-Content $log | Select-Object -Last 1) | ConvertFrom-Json
    $ok = $entry.result -eq $result
    foreach ($text in $expect) { if ($out -notlike "*$text*") { $ok = $false; Write-Host "  missing: $text" } }
    if ($ok) { Write-Host "PASS $name" } else { Write-Host "FAIL $name (result=$($entry.result) detail=$($entry.detail))"; Write-Host $out; $script:failures++ }
}

$id = 'resp-0123456789ab'
Test-Action 'block apply' 'block-ip' @{ op = 'apply'; request_id = $id; srcip = '203.0.113.7' } @('name=Vigilance-Block-203.0.113.7', 'dir=in', 'dir=out', 'action=block', 'remoteip=203.0.113.7')
Test-Action 'block undo' 'block-ip' @{ op = 'undo'; request_id = $id; srcip = '203.0.113.7' } @('delete rule name=Vigilance-Block-203.0.113.7')
Test-Action 'block protected' 'block-ip' @{ op = 'apply'; request_id = $id; srcip = '192.168.0.12' } @() 'refused'
Test-Action 'block tailscale protected' 'block-ip' @{ op = 'apply'; request_id = $id; srcip = '100.101.92.94' } @() 'refused'
Test-Action 'isolate apply' 'isolate' @{ op = 'apply'; request_id = $id; allow_ips = @('192.168.0.12', '100.101.92.94') } @('Vigilance-Isolate-Allow-192.168.0.12', 'Vigilance-Isolate-Allow-100.101.92.94', 'blockinbound,blockoutbound')
Test-Action 'isolate without manager' 'isolate' @{ op = 'apply'; request_id = $id; allow_ips = @() } @() 'refused'
Test-Action 'isolate undo' 'isolate' @{ op = 'undo'; request_id = $id } @('blockinbound,allowoutbound', 'delete rule name=Vigilance-Isolate-Allow')
Test-Action 'user disable' 'user' @{ op = 'apply'; request_id = $id; user = 'soartest' } @('net user soartest /active:no')
Test-Action 'user enable' 'user' @{ op = 'undo'; request_id = $id; user = 'soartest' } @('net user soartest /active:yes')
Test-Action 'user protected' 'user' @{ op = 'apply'; request_id = $id; user = 'Administrator' } @() 'refused'
Test-Action 'user domain form protected' 'user' @{ op = 'apply'; request_id = $id; user = 'LAB\izzat' } @() 'refused'
Test-Action 'forensics' 'forensics' @{ op = 'apply'; request_id = $id } @('vigilance-forensics\resp-0123456789ab')
Test-Action 'forensics bad id' 'forensics' @{ op = 'apply'; request_id = '..\..\x' } @() 'refused'
Test-Action 'forensics undo refused' 'forensics' @{ op = 'undo'; request_id = $id } @() 'refused'
Test-Action 'block this-net refused' 'block-ip' @{ op = 'apply'; request_id = $id; srcip = '0.0.0.1' } @() 'refused'
Test-Action 'block multicast refused' 'block-ip' @{ op = 'apply'; request_id = $id; srcip = '224.0.0.1' } @() 'refused'
Test-Action 'block reserved refused' 'block-ip' @{ op = 'apply'; request_id = $id; srcip = '240.0.0.1' } @() 'refused'
Test-Action 'block mapped reserved refused' 'block-ip' @{ op = 'apply'; request_id = $id; srcip = '::ffff:240.0.0.1' } @() 'refused'
Test-Action 'block broadcast refused' 'block-ip' @{ op = 'apply'; request_id = $id; srcip = '255.255.255.255' } @() 'refused'
Test-Action 'user bad chars refused' 'user' @{ op = 'apply'; request_id = $id; user = 'bad;user' } @() 'refused'

Remove-Item -Recurse -Force $tmp
if ($failures) { Write-Host "$failures FAILED"; exit 1 }
Write-Host 'WHATIF OK'
