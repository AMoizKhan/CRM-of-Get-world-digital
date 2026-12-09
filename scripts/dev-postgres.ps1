$pgHome = if ($env:PG_HOME) { $env:PG_HOME } else { "C:\Users\m\pgsql-17\pgsql" }
$bin = Join-Path $pgHome "bin"
$data = if ($env:PG_DATA) { $env:PG_DATA } else { "C:\Users\m\pgdata" }
$initdb = Join-Path $bin "initdb.exe"
$pgctl = Join-Path $bin "pg_ctl.exe"
$createdb = Join-Path $bin "createdb.exe"

if (-not (Test-Path $initdb)) {
  Write-Error "PostgreSQL binaries were not found at $bin. Install PostgreSQL 17 or set PG_HOME."
  exit 1
}

if (-not (Test-Path (Join-Path $data "PG_VERSION"))) {
  $pw = Join-Path $env:TEMP "getworld-pg-password.txt"
  Set-Content -Path $pw -Value "postgres" -NoNewline
  & $initdb -D $data -U postgres -A scram-sha-256 --pwfile=$pw -E UTF8 --locale=C
  Remove-Item $pw
}

$log = Join-Path (Split-Path $data -Parent) "pgdata-5433.log"

& $pgctl -D $data status *> $null
if ($LASTEXITCODE -ne 0) {
  & $pgctl -D $data -l $log -o "-p 5433" start
  if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
  }
}
$env:PGPASSWORD = "postgres"
& $createdb -h 127.0.0.1 -p 5433 -U postgres getworld_crm 2>$null
if ($LASTEXITCODE -ne 0) {
  Write-Output "Database getworld_crm already exists."
}
Write-Output "PostgreSQL is ready on 127.0.0.1:5433, database getworld_crm, user postgres."
