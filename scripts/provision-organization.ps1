<#
.SYNOPSIS
Creates a church (tenant and organization, both active) and assigns its first
administrator, in one audited transaction.

.EXAMPLE
.\scripts\provision-organization.ps1 -Name "Grace Fellowship" -Type CHURCH `
  -AdminEmail admin@example.com -OperatorName "Jane Operator"

The administrator must already have signed up, verified their email and turned
on two-step verification. Nothing is created if any check fails.
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$Name,
    [Parameter(Mandatory = $true)]
    [ValidateSet('CHURCH', 'CONGREGATION', 'BRANCH', 'DENOMINATION', 'OTHER_APPROVED_UNIT')]
    [string]$Type,
    [Parameter(Mandatory = $true)]
    [string]$AdminEmail,
    [Parameter(Mandatory = $true)]
    [string]$OperatorName,
    [string]$TimeZone = 'Africa/Lusaka'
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

Write-Output "Create '$Name' ($Type, $TimeZone) with $AdminEmail as its first administrator."
if ((Read-Host 'Type PROVISION to continue') -cne 'PROVISION') {
    throw 'Nothing was created.'
}

$previousDatabaseUrl = [Environment]::GetEnvironmentVariable('DIRECT_DATABASE_URL', 'Process')
try {
    $env:DIRECT_DATABASE_URL = $directDatabaseUrl
    Push-Location $repositoryRoot
    try {
        & npm run provision:organization --silent `
            --workspace @church-erp/api `
            -- `
            --name $Name `
            --type $Type `
            --admin-email $AdminEmail `
            --operator $OperatorName `
            --time-zone $TimeZone `
            --confirm-provision
        if ($LASTEXITCODE -ne 0) {
            throw "Organization provisioning failed (exit code $LASTEXITCODE)."
        }
    }
    finally {
        Pop-Location
    }
}
finally {
    [Environment]::SetEnvironmentVariable('DIRECT_DATABASE_URL', $previousDatabaseUrl, 'Process')
}
