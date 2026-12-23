# Sends eSSL eTimeTrackLite punches to the HR portal. Run with 32-bit PowerShell.
param([switch]$Preview)
$ErrorActionPreference = 'Stop'
$cfg = Get-Content "$PSScriptRoot\config.json" -Raw | ConvertFrom-Json
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$copy = "$env:TEMP\essl_sync_copy.mdb"
Copy-Item $cfg.database $copy -Force
$con = New-Object System.Data.OleDb.OleDbConnection("Provider=Microsoft.Jet.OLEDB.4.0;Data Source=$copy")
$con.Open()
function Query($sql) {
  $table = New-Object System.Data.DataTable
  [void](New-Object System.Data.OleDb.OleDbDataAdapter($sql, $con)).Fill($table)
  $table.Rows
}

$names = @{}
Query "SELECT EmployeeCodeInDevice, EmployeeName FROM Employees" | ForEach-Object { $names["$($_.EmployeeCodeInDevice)"] = "$($_.EmployeeName)" }

$from = (Get-Date).Date.AddDays(-[int]$cfg.days)
$tables = @($from, (Get-Date)) | ForEach-Object { "DeviceLogs_$($_.Month)_$($_.Year)" } | Select-Object -Unique
$punches = foreach ($t in $tables) {
  if ($con.GetSchema('Tables').Select("TABLE_NAME = '$t'").Count) {
    Query "SELECT UserId, LogDate FROM [$t] WHERE LogDate >= #$($from.ToString('yyyy-MM-dd'))#"
  }
}
$con.Close()

$map = @{}
if (Test-Path "$PSScriptRoot\map.csv") {
  Import-Csv "$PSScriptRoot\map.csv" | ForEach-Object { $map["$($_.code)".Trim()] = "$($_.username)".Trim() }
}

$rows = @($punches | Group-Object { "$($_.UserId)|$($_.LogDate.ToString('yyyy-MM-dd'))" } | ForEach-Object {
  $times = @($_.Group | ForEach-Object { $_.LogDate } | Sort-Object)
  $code, $date = $_.Name.Split('|')
  $out = ''
  if ($times.Count -gt 1) { $out = $times[-1].ToString('HH:mm') }
  @{ code = $code; name = "$($names[$code])"; date = $date; in = $times[0].ToString('HH:mm'); out = $out }
})
if (-not $rows.Count) { "No punches found"; exit }

$body = @{ rows = $rows; map = $map; preview = [bool]$Preview } | ConvertTo-Json -Depth 4
$res = Invoke-RestMethod -Uri $cfg.url -Method Post -Headers @{ 'x-essl-key' = $cfg.key } `
  -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))

if ($Preview) { "PREVIEW only, nothing saved. Day records: $($rows.Count)" }
else { "$(Get-Date)  saved=$($res.saved) skipped=$($res.skipped) failed=$($res.failed.Count)"; $res.failed }
if ($res.unmatched) { "Not matched (add to map.csv):"; $res.unmatched }
