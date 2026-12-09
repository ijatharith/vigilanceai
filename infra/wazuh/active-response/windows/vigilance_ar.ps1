<#
Vigilance Active Response script for Windows Wazuh agents (PowerShell 5.1).

Wazuh runs one of the .cmd wrappers in active-response\bin, which calls this
script with -Action block-ip | isolate | user | forensics. Wazuh writes one JSON
message to stdin; Vigilance's instructions are in parameters.alert.data.vigilance:
  {"op": "apply"|"undo", "request_id": "resp-...", "srcip": ..., "user": ..., "allow_ips": [...]}

Every run appends one JSON line to active-responses.log. Targets are
re-validated here as defence in depth. -WhatIf prints the commands instead of
running them; -InputJson replaces stdin (both are for testing).
#>
param(
    [Parameter(Mandatory = $true)][ValidateSet('block-ip', 'isolate', 'user', 'forensics')][string]$Action,
    [string]$InputJson,
    [switch]$WhatIf,
    [string]$LogPath = "${env:ProgramFiles(x86)}\ossec-agent\active-response\active-responses.log",
    [string]$BaseDir = "${env:ProgramFiles(x86)}\ossec-agent\active-response"
)

$ErrorActionPreference = 'Stop'
$ProtectedNets = @('192.168.0.0/24', '100.64.0.0/10')
$ProtectedUsers = @('root', 'izzat', 'majdi', 'administrator', 'wazuh', 'ossec', 'docker')
$TailscaleExe = "$env:ProgramFiles\Tailscale\tailscaled.exe"

class Refused : System.Exception { Refused([string]$m) : base($m) {} }

function Write-ArLog([hashtable]$entry) {
    $entry.timestamp = (Get-Date).ToUniversalTime().ToString('o')
    $entry.vigilance = $true
    Add-Content -Path $LogPath -Value ($entry | ConvertTo-Json -Compress) -Encoding UTF8
}

function Invoke-Step([string]$exe, [string[]]$arguments, [switch]$AllowFailure) {
    if ($WhatIf) { Write-Output ("WHATIF: $exe " + ($arguments -join ' ')); return }
    & $exe @arguments | Out-Null
    if ($LASTEXITCODE -ne 0 -and -not $AllowFailure) { throw "$exe failed with exit code $LASTEXITCODE" }
}

function Test-InNetwork([System.Net.IPAddress]$ip, [string]$cidr) {
    $parts = $cidr.Split('/')
    $net = [System.Net.IPAddress]::Parse($parts[0])
    if ($ip.AddressFamily -ne $net.AddressFamily) { return $false }
    $bits = [int]$parts[1]
    $a = $ip.GetAddressBytes(); $b = $net.GetAddressBytes()
    for ($i = 0; $i -lt $a.Length; $i++) {
        $take = [Math]::Max(0, [Math]::Min(8, $bits - 8 * $i))
        if ($take -eq 0) { break }
        $mask = [byte]((0xFF -shl (8 - $take)) -band 0xFF)
        if (($a[$i] -band $mask) -ne ($b[$i] -band $mask)) { return $false }
    }
    return $true
}

function Get-CheckedIp([string]$value) {
    $ip = $null
    if (-not [System.Net.IPAddress]::TryParse("$value".Trim(), [ref]$ip)) { throw [Refused]::new('invalid ip') }
    if ($ip.IsIPv4MappedToIPv6) { $ip = $ip.MapToIPv4() }
    if ([System.Net.IPAddress]::IsLoopback($ip) -or $ip.IsIPv6LinkLocal -or $ip.IsIPv6Multicast -or
        $ip.Equals([System.Net.IPAddress]::Any) -or $ip.Equals([System.Net.IPAddress]::IPv6Any)) { throw [Refused]::new('protected ip') }
    $bytes = $ip.GetAddressBytes()
    if ($ip.AddressFamily -eq 'InterNetwork' -and ($bytes[0] -ge 224 -or $bytes[0] -eq 0 -or ($bytes[0] -eq 169 -and $bytes[1] -eq 254))) { throw [Refused]::new('protected ip') }
    foreach ($cidr in $ProtectedNets) { if (Test-InNetwork $ip $cidr) { throw [Refused]::new('protected ip') } }
    return $ip.ToString()
}

function Invoke-BlockIp($op, $data) {
    $ip = Get-CheckedIp $data.srcip
    $name = "Vigilance-Block-$ip"
    if ($op -eq 'apply') {
        Invoke-Step netsh @('advfirewall', 'firewall', 'delete', 'rule', "name=$name") -AllowFailure
        Invoke-Step netsh @('advfirewall', 'firewall', 'add', 'rule', "name=$name", 'dir=in', 'action=block', "remoteip=$ip")
        Invoke-Step netsh @('advfirewall', 'firewall', 'add', 'rule', "name=$name", 'dir=out', 'action=block', "remoteip=$ip")
        return "blocked $ip"
    }
    Invoke-Step netsh @('advfirewall', 'firewall', 'delete', 'rule', "name=$name") -AllowFailure
    return "unblocked $ip"
}

function Invoke-Isolate($op, $data) {
    if ($op -eq 'apply') {
        $allow = @()
        foreach ($item in @($data.allow_ips)) {
            if (-not $item) { continue }
            $ip = $null
            if (-not [System.Net.IPAddress]::TryParse("$item", [ref]$ip)) { throw [Refused]::new('invalid manager address') }
            $allow += $ip.ToString()
        }
        if ($allow.Count -eq 0) { throw [Refused]::new('isolation needs at least one manager address to stay reachable') }
        Invoke-Step netsh @('advfirewall', 'set', 'allprofiles', 'state', 'on')
        foreach ($ip in $allow) {
            Invoke-Step netsh @('advfirewall', 'firewall', 'delete', 'rule', "name=Vigilance-Isolate-Allow-$ip") -AllowFailure
            Invoke-Step netsh @('advfirewall', 'firewall', 'add', 'rule', "name=Vigilance-Isolate-Allow-$ip", 'dir=in', 'action=allow', "remoteip=$ip")
            Invoke-Step netsh @('advfirewall', 'firewall', 'add', 'rule', "name=Vigilance-Isolate-Allow-$ip", 'dir=out', 'action=allow', "remoteip=$ip")
        }
        # Keep the Tailscale tunnel up, or an endpoint that reaches the manager over Tailscale could never be released.
        if ($WhatIf -or (Test-Path $TailscaleExe)) {
            Invoke-Step netsh @('advfirewall', 'firewall', 'delete', 'rule', 'name=Vigilance-Isolate-Allow-Tailscale') -AllowFailure
            Invoke-Step netsh @('advfirewall', 'firewall', 'add', 'rule', 'name=Vigilance-Isolate-Allow-Tailscale', 'dir=out', 'action=allow', "program=$TailscaleExe")
            Invoke-Step netsh @('advfirewall', 'firewall', 'add', 'rule', 'name=Vigilance-Isolate-Allow-Tailscale', 'dir=in', 'action=allow', "program=$TailscaleExe")
        }
        Invoke-Step netsh @('advfirewall', 'set', 'allprofiles', 'firewallpolicy', 'blockinbound,blockoutbound')
        return 'isolated; allowed ' + ($allow -join ', ')
    }
    Invoke-Step netsh @('advfirewall', 'set', 'allprofiles', 'firewallpolicy', 'blockinbound,allowoutbound')
    $names = @()
    if (-not $WhatIf) {
        $names = @(Get-NetFirewallRule -DisplayName 'Vigilance-Isolate-Allow*' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty DisplayName -Unique)
    }
    if ($WhatIf) { $names = @('Vigilance-Isolate-Allow-*') }
    foreach ($n in $names) { Invoke-Step netsh @('advfirewall', 'firewall', 'delete', 'rule', "name=$n") -AllowFailure }
    return 'released'
}

function Invoke-User($op, $data) {
    $name = "$($data.user)".Trim()
    $bare = ($name -split '\\')[-1].Split('@')[0]
    if ($ProtectedUsers -contains $bare.ToLower()) { throw [Refused]::new('protected account') }
    if ($name -notmatch '^[A-Za-z0-9._-]{1,64}$') { throw [Refused]::new('invalid user name') }
    $flag = if ($op -eq 'apply') { '/active:no' } else { '/active:yes' }
    Invoke-Step net @('user', $name, $flag)
    return "$(if ($op -eq 'apply') { 'disabled' } else { 'enabled' }) $name"
}

function Invoke-Forensics($op, $data) {
    if ($op -ne 'apply') { throw [Refused]::new('forensics has no undo') }
    $folder = Join-Path $BaseDir "vigilance-forensics\$($data.request_id)"
    if ($WhatIf) { Write-Output "WHATIF: collect forensics into $folder"; return "bundle would be written to $folder" }
    New-Item -ItemType Directory -Force -Path $folder | Out-Null
    $collect = @{
        'processes.txt'   = { Get-Process | Sort-Object Id | Format-Table -AutoSize Id, ProcessName, Path | Out-String -Width 400 }
        'connections.txt' = { Get-NetTCPConnection | Format-Table -AutoSize LocalAddress, LocalPort, RemoteAddress, RemotePort, State, OwningProcess | Out-String -Width 400 }
        'users.txt'       = { Get-LocalUser | Format-Table -AutoSize Name, Enabled, LastLogon | Out-String -Width 400 }
        'security-events.txt' = { Get-WinEvent -LogName Security -MaxEvents 200 | Format-List TimeCreated, Id, Message | Out-String -Width 400 }
    }
    foreach ($file in $collect.Keys) {
        try { & $collect[$file] | Set-Content -Path (Join-Path $folder $file) -Encoding UTF8 }
        catch { "[not collected: $($_.Exception.GetType().Name)]" | Set-Content -Path (Join-Path $folder $file) -Encoding UTF8 }
    }
    return "bundle written to $folder"
}

$entry = @{ action = "vigilance-$Action"; request_id = $null; op = $null }
try {
    $raw = if ($InputJson) { $InputJson } else { [Console]::In.ReadLine() }
    $data = ($raw | ConvertFrom-Json).parameters.alert.data.vigilance
    if (-not $data) { throw 'missing vigilance data' }
    $entry.request_id = $data.request_id
    $entry.op = $data.op
}
catch {
    $entry.result = 'error'; $entry.detail = 'malformed Active Response message'
    Write-ArLog $entry
    exit 2
}

try {
    if ("$($data.request_id)" -notmatch '^resp-[0-9a-f]{12}$') { throw [Refused]::new('invalid request id') }
    if (@('apply', 'undo') -notcontains $data.op) { throw [Refused]::new('invalid op') }
    $detail = switch ($Action) {
        'block-ip' { Invoke-BlockIp $data.op $data }
        'isolate' { Invoke-Isolate $data.op $data }
        'user' { Invoke-User $data.op $data }
        'forensics' { Invoke-Forensics $data.op $data }
    }
    $entry.result = 'ok'
    $entry.detail = ($detail | Where-Object { $_ -notlike 'WHATIF:*' } | Select-Object -Last 1)
    $detail | Where-Object { $_ -like 'WHATIF:*' }
    Write-ArLog $entry
    exit 0
}
catch [Refused] {
    $entry.result = 'refused'; $entry.detail = $_.Exception.Message
    Write-ArLog $entry
    exit 3
}
catch {
    $entry.result = 'error'; $entry.detail = "$($_.Exception.GetType().Name): $($_.Exception.Message)"
    Write-ArLog $entry
    exit 1
}
