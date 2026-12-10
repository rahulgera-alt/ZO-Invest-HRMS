<#
  COSEC → HRMS relay. Runs on an always-on office PC that can reach the COSEC server.

  It reads daily attendance from the COSEC Web API (v2, attendance-daily) and pushes it to the HRMS.
  Nothing secret is stored in this file:
    - COSEC login: saved once, encrypted for this Windows user, with
        Get-Credential | Export-Clixml "$env:USERPROFILE\.hrms\cosec-cred.xml"
    - HRMS sync secret: saved once, encrypted, with
        Read-Host -AsSecureString "HRMS sync secret" | Export-Clixml "$env:USERPROFILE\.hrms\hrms-secret.xml"

  Usage (backfill from 1 Dec, then every 15 minutes via Task Scheduler):
    powershell -ExecutionPolicy Bypass -File cosec-relay.ps1 -From 2026-12-01
    powershell -ExecutionPolicy Bypass -File cosec-relay.ps1            # today and yesterday
#>
param(
  [string]$CosecBase = "http://192.168.1.110/COSEC/api.svc/v2",
  [string]$HrmsUrl   = "https://YOUR-HRMS-DOMAIN/api/integrations/cosec",
  [string]$From      = (Get-Date).AddDays(-1).ToString("yyyy-MM-dd"),
  [string]$To        = (Get-Date).ToString("yyyy-MM-dd")
)
$ErrorActionPreference = "Stop"
$dir = Join-Path $env:USERPROFILE ".hrms"
$cred = Import-Clixml (Join-Path $dir "cosec-cred.xml")
$secret = (New-Object System.Net.NetworkCredential("", (Import-Clixml (Join-Path $dir "hrms-secret.xml")))).Password

$basic = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("$($cred.UserName):$($cred.GetNetworkCredential().Password)"))
$start = [datetime]::ParseExact($From, "yyyy-MM-dd", $null)
$end   = [datetime]::ParseExact($To, "yyyy-MM-dd", $null)

# COSEC limits date ranges, so fetch in 7-day windows.
for ($d = $start; $d -le $end; $d = $d.AddDays(7)) {
  $e = if ($d.AddDays(6) -lt $end) { $d.AddDays(6) } else { $end }
  $range = "{0}-{1}" -f $d.ToString("ddMMyyyy"), $e.ToString("ddMMyyyy")
  $fields = "userid,username,processdate,punch1,punch2,punch3,punch4,punch5,punch6,punch7,punch8,punch9,punch10,punch11,punch12,worktime"
  $url = "$CosecBase/attendance-daily?action=get;date-range=$range;range=all;field-name=$fields"
  $body = (Invoke-WebRequest -Uri $url -Headers @{ Authorization = "Basic $basic" } -UseBasicParsing).Content
  $res = Invoke-RestMethod -Method Post -Uri $HrmsUrl -Headers @{ Authorization = "Bearer $secret" } -ContentType "text/plain; charset=utf-8" -Body $body
  Write-Host ("{0}: received {1}, written {2}, kept {3} regularized, unmatched: {4}" -f $range, $res.received, $res.written, $res.skippedLocked, ($res.unmatched -join ", "))
}
