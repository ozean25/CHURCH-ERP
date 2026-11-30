$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$repositoryRoot = Split-Path -Parent $PSScriptRoot
$environmentFile = Join-Path $repositoryRoot '.env'
if (-not (Test-Path $environmentFile)) {
    throw 'Local database credentials are not configured. Run .\scripts\setup-local-postgres.ps1 first.'
}

$configuration = @{}
foreach ($line in Get-Content -LiteralPath $environmentFile) {
    if ($line -match '^([A-Z_]+)="(.*)"$') {
        $configuration[$Matches[1]] = $Matches[2]
    }
}

$requiredVariables = @(
    'DATABASE_URL',
    'DIRECT_DATABASE_URL',
    'TENANT_ISOLATION_TEST_DATABASE_URL'
)
foreach ($name in $requiredVariables) {
    if (-not $configuration.ContainsKey($name)) {
        throw "The local .env is missing required setting '$name'. Re-run the local PostgreSQL setup script."
    }
}

$variablesToRestore = @(
    'DATABASE_URL',
    'TENANT_ISOLATION_TEST_DATABASE_URL',
    'TENANT_ISOLATION_SETUP_DATABASE_URL'
)
$previousValues = @{}
foreach ($name in $variablesToRestore) {
    $previousValues[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

function Invoke-ProjectCheck {
    param([Parameter(Mandatory = $true)][string[]]$Arguments)

    & npm @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Validation failed: npm $($Arguments -join ' ') (exit code $LASTEXITCODE)."
    }
}

function Invoke-ApiHealthCheck {
    $apiDirectory = Join-Path $repositoryRoot 'apps\api'
    $stdoutPath = Join-Path $env:TEMP "church-erp-api-$PID-stdout.log"
    $stderrPath = Join-Path $env:TEMP "church-erp-api-$PID-stderr.log"
    $originalPort = [Environment]::GetEnvironmentVariable('PORT', 'Process')
    $serverProcess = $null

    try {
        $env:PORT = '4147'
        $serverProcess = Start-Process `
            -FilePath 'node.exe' `
            -ArgumentList 'dist/main' `
            -WorkingDirectory $apiDirectory `
            -PassThru `
            -WindowStyle Hidden `
            -RedirectStandardOutput $stdoutPath `
            -RedirectStandardError $stderrPath

        $health = $null
        $lastFailure = $null
        for ($attempt = 0; $attempt -lt 30; $attempt++) {
            if ($serverProcess.HasExited) {
                throw 'API process exited before the health check. Inspect local diagnostics without sharing credentials.'
            }

            try {
                $health = Invoke-RestMethod `
                    -Uri 'http://127.0.0.1:4147/api/v1/health' `
                    -TimeoutSec 2
                break
            }
            catch {
                $lastFailure = $_.Exception.Message
                Start-Sleep -Seconds 1
            }
        }

        if ($null -eq $health -or $health.status -ne 'ok') {
            throw "API health check did not pass. Last probe error: $lastFailure"
        }

        $readiness = Invoke-RestMethod `
            -Uri 'http://127.0.0.1:4147/api/v1/health/ready' `
            -TimeoutSec 5
        if ($readiness.status -ne 'ready') {
            throw 'API readiness endpoint did not report ready.'
        }
        Write-Output 'API liveness and database readiness endpoints responded successfully.'
    }
    finally {
        if ($null -ne $serverProcess -and -not $serverProcess.HasExited) {
            Stop-Process -Id $serverProcess.Id -Force
        }
        [Environment]::SetEnvironmentVariable('PORT', $originalPort, 'Process')
        Remove-Item -LiteralPath $stdoutPath, $stderrPath -Force -ErrorAction SilentlyContinue
    }
}

Push-Location $repositoryRoot
try {
    Write-Output 'Generating Prisma client.'
    Invoke-ProjectCheck -Arguments @('run', 'prisma:generate')

    Write-Output 'Applying migrations to the local development database.'
    $env:DATABASE_URL = $configuration['DIRECT_DATABASE_URL']
    Invoke-ProjectCheck -Arguments @('run', 'db:migrate:deploy')

    Write-Output 'Applying migrations to the dedicated tenant-isolation test database.'
    $env:DATABASE_URL = $configuration['DIRECT_DATABASE_URL']
    $testMigratorUrl = [Uri]$configuration['DIRECT_DATABASE_URL']
    $testBuilder = [System.UriBuilder]::new($testMigratorUrl)
    $testBuilder.Path = '/church_erp_test'
    $env:DATABASE_URL = $testBuilder.Uri.ToString()
    Invoke-ProjectCheck -Arguments @('run', 'db:migrate:deploy')

    Write-Output 'Validating Prisma schema and running API unit tests.'
    $env:DATABASE_URL = $configuration['DATABASE_URL']
    Invoke-ProjectCheck -Arguments @('run', 'prisma:validate')
    Invoke-ProjectCheck -Arguments @('run', 'test', '--workspace', '@church-erp/api')

    Write-Output 'Running PostgreSQL tenant-isolation integration tests.'
    $env:TENANT_ISOLATION_TEST_DATABASE_URL = $configuration['TENANT_ISOLATION_TEST_DATABASE_URL']
    $testSetupUrl = [Uri]$configuration['DIRECT_DATABASE_URL']
    $testSetupBuilder = [System.UriBuilder]::new($testSetupUrl)
    $testSetupBuilder.Path = '/church_erp_test'
    $env:TENANT_ISOLATION_SETUP_DATABASE_URL = $testSetupBuilder.Uri.ToString()
    Invoke-ProjectCheck -Arguments @('run', 'test:api:integration')

    Write-Output 'Running API lint, typecheck, and build.'
    Invoke-ProjectCheck -Arguments @('run', 'lint:api')
    Invoke-ProjectCheck -Arguments @('run', 'typecheck:api')
    Invoke-ProjectCheck -Arguments @('run', 'build:api')

    Write-Output 'Running web lint, typecheck, and production build.'
    Invoke-ProjectCheck -Arguments @('run', 'lint:web')
    Invoke-ProjectCheck -Arguments @('run', 'typecheck:web')
    Invoke-ProjectCheck -Arguments @('run', 'build:web')

    Write-Output 'Running web browser tests (requires: npx --workspace @church-erp/web playwright install chromium).'
    Invoke-ProjectCheck -Arguments @('run', 'test:e2e:web')

    Write-Output 'Running real-API browser tests against the test database (ports 4000 and 3101 must be free; stop any development API first).'
    Invoke-ProjectCheck -Arguments @('run', 'test:e2e:web:api')

    Write-Output 'Starting the API and probing its health endpoint.'
    Invoke-ApiHealthCheck

    Write-Output 'All configured local validation checks passed.'
}
finally {
    foreach ($name in $variablesToRestore) {
        [Environment]::SetEnvironmentVariable($name, $previousValues[$name], 'Process')
    }
    Pop-Location
}
