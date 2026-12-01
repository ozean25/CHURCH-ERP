<#
.SYNOPSIS
Suspends, reactivates or closes an organization (DEC-115), with a reason, audited.

.EXAMPLE
.\scripts\set-organization-status.ps1 -OrganizationId <uuid> -Action suspend `
  -Reason "Unpaid invoice since October" -OperatorName "Jane Operator"

A suspended organization cannot be opened by anyone until it is reactivated.
Closure is final; close a church's branches and congregations first.
#>
param(
    [Parameter(Mandatory = $true)]
    [Guid]$OrganizationId,
    [Parameter(Mandatory = $true)]
    [ValidateSet('suspend', 'reactivate', 'close')]
    [string]$Action,
    [Parameter(Mandatory = $true)]
    [string]$Reason,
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

Write-Output "About to $Action organization $OrganizationId. Reason: $Reason"
if ((Read-Host "Type $($Action.ToUpperInvariant()) to continue") -cne $Action.ToUpperInvariant()) {
    throw 'Nothing was changed.'
}

$previousDatabaseUrl = [Environment]::GetEnvironmentVariable('DIRECT_DATABASE_URL', 'Process')
try {
    $env:DIRECT_DATABASE_URL = $directDatabaseUrl
    Push-Location $repositoryRoot
    try {
        & npm run organization:set-status --silent `
            --workspace @church-erp/api `
            -- `
            --organization-id ($OrganizationId.ToString()) `
            --action $Action `
            --reason $Reason `
            --operator $OperatorName `
            --confirm-status-change
        if ($LASTEXITCODE -ne 0) {
            throw "Organization status change failed (exit code $LASTEXITCODE)."
        }
    }
    finally {
        Pop-Location
    }
}
finally {
    [Environment]::SetEnvironmentVariable('DIRECT_DATABASE_URL', $previousDatabaseUrl, 'Process')
}
