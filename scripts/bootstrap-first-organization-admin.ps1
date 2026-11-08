param(
    [Parameter(Mandatory = $true)]
    [Guid]$UserAccountId,
    [Parameter(Mandatory = $true)]
    [Guid]$OrganizationId,
    [Parameter(Mandatory = $true)]
    [string]$OperatorName
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$repositoryRoot = Split-Path -Parent $PSScriptRoot
$environmentFile = Join-Path $repositoryRoot '.env'
if (-not (Test-Path -LiteralPath $environmentFile)) {
    throw 'The local .env file is missing. Run .\scripts\setup-local-postgres.ps1 first.'
}

$directDatabaseUrl = $null
foreach ($line in Get-Content -LiteralPath $environmentFile) {
    if ($line -match '^DIRECT_DATABASE_URL="(.*)"$') {
        $directDatabaseUrl = $Matches[1]
        break
    }
}
if ([string]::IsNullOrWhiteSpace($directDatabaseUrl)) {
    throw 'The local .env file does not contain DIRECT_DATABASE_URL.'
}
if ([string]::IsNullOrWhiteSpace($OperatorName)) {
    throw 'OperatorName must identify the responsible provisioning operator.'
}

$previousDatabaseUrl = [Environment]::GetEnvironmentVariable(
    'DIRECT_DATABASE_URL',
    'Process'
)
try {
    $env:DIRECT_DATABASE_URL = $directDatabaseUrl
    Push-Location $repositoryRoot
    try {
        & npm run bootstrap:first-organization-admin `
            --workspace @church-erp/api `
            -- `
            --user-account-id ($UserAccountId.ToString()) `
            --organization-id ($OrganizationId.ToString()) `
            --operator $OperatorName `
            --confirm-first-admin
        if ($LASTEXITCODE -ne 0) {
            throw "First administrator bootstrap failed (exit code $LASTEXITCODE)."
        }
    }
    finally {
        Pop-Location
    }
}
finally {
    [Environment]::SetEnvironmentVariable(
        'DIRECT_DATABASE_URL',
        $previousDatabaseUrl,
        'Process'
    )
}
