param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if (docker ps -aq --filter 'name=^resqnet-upgrade-test-api$') {
  throw 'An isolated test container already exists. Reuse it, or explicitly remove only resqnet-upgrade-test-api before preparing another.'
}
if (-not $SkipBuild) {
  docker build -t codex-api:upgrade ./backend
  if ($LASTEXITCODE -ne 0) { throw 'Test image build failed' }
}
$testDatabase = 'resqnet_upgrade_' + (Get-Date -Format 'yyyyMMddHHmmss')
if ($testDatabase -notmatch '^resqnet_upgrade_[0-9]+$') { throw 'Unsafe database name' }
$postgresContainer = (docker compose ps -q postgres).Trim()
if (-not $postgresContainer) { throw 'Start Compose infrastructure first' }
$postgresConfig = (docker inspect $postgresContainer | ConvertFrom-Json)[0]
$databasePassword = ($postgresConfig.Config.Env | Where-Object { $_.StartsWith('POSTGRES_PASSWORD=') }).Substring(18)
$testNetwork = $postgresConfig.NetworkSettings.Networks.PSObject.Properties.Name | Select-Object -First 1
docker exec $postgresContainer createdb -U resqnet $testDatabase
if ($LASTEXITCODE -ne 0) { throw 'Could not create isolated test database' }
New-Item -ItemType Directory -Force artifacts | Out-Null
Set-Content artifacts/test-database.txt $testDatabase
$testEnvPath = Join-Path $env:TEMP ('resqnet-integration-' + [guid]::NewGuid().ToString('N') + '.env')
try {
  @("SPRING_DATASOURCE_URL=jdbc:postgresql://postgres:5432/$testDatabase",'SPRING_DATASOURCE_USERNAME=resqnet',"SPRING_DATASOURCE_PASSWORD=$databasePassword",'SPRING_DATA_REDIS_HOST=redis','SPRING_DATA_REDIS_DATABASE=15','SPRING_KAFKA_BOOTSTRAP_SERVERS=kafka:29092','RESQNET_LOCAL_DEMO=true','RESQNET_DEMO_AUTO_START=false','RESQNET_ROUTING_BASE_URL=http://host.docker.internal:18090','RESQNET_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,http://127.0.0.1:5174') | Set-Content -LiteralPath $testEnvPath
  docker run -d --name resqnet-upgrade-test-api --network $testNetwork -p 127.0.0.1:8082:8080 --env-file $testEnvPath codex-api:upgrade
  if ($LASTEXITCODE -ne 0) { throw 'Could not start isolated test API' }
} finally {
  # This exact temporary credential file is the only file removed.
  Remove-Item -LiteralPath $testEnvPath -ErrorAction SilentlyContinue
}
Write-Host "Created isolated database $testDatabase; application database unchanged."
Write-Host 'Start node tests/routing-fixture.mjs, then run API tests. Browser tests require Vite port 5174 proxying to 8082.'
