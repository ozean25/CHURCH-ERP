param(
    [string]$PsqlPath = 'C:\Program Files\PostgreSQL\18\bin\psql.exe',
    [string]$HostName = '127.0.0.1',
    [int]$Port = 5432
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$repositoryRoot = Split-Path -Parent $PSScriptRoot
$rolesScript = Join-Path $repositoryRoot 'prisma\roles.sql'
$environmentFile = Join-Path $repositoryRoot '.env'

if (-not (Test-Path $PsqlPath)) {
    throw "PostgreSQL psql executable was not found at '$PsqlPath'. Pass -PsqlPath to its installed location."
}
if (-not (Test-Path $rolesScript)) {
    throw "Expected database roles script was not found at '$rolesScript'."
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'npm is required to generate local database credentials.'
}

$ignoreResult = & git -C $repositoryRoot check-ignore --quiet .env 2>&1
if ($LASTEXITCODE -ne 0) {
    throw 'The repository does not ignore .env; refusing to write database credentials.'
}

$adminUser = Read-Host 'Local PostgreSQL administrator [postgres]'
if ([string]::IsNullOrWhiteSpace($adminUser)) {
    $adminUser = 'postgres'
}

$secureAdminPassword = Read-Host "Password for PostgreSQL administrator '$adminUser' (input is hidden)" -AsSecureString
$adminCredential = [System.Management.Automation.PSCredential]::new(
    $adminUser,
    $secureAdminPassword
)
$adminPassword = $adminCredential.GetNetworkCredential().Password
$runtimePassword = $null
$migratorPassword = $null
$authRateLimitSecret = $null
$csrfSecret = $null
$mfaEncryptionKey = $null
$existingMfaEncryptionKey = $null

if (Test-Path -LiteralPath $environmentFile) {
    foreach ($line in Get-Content -LiteralPath $environmentFile) {
        if ($line -match '^MFA_ENCRYPTION_KEY=') {
            if ($line -notmatch '^MFA_ENCRYPTION_KEY="(.*)"$') {
                throw 'The existing MFA_ENCRYPTION_KEY entry is malformed; refusing to replace an encryption key that may protect enrolled accounts.'
            }
            $candidate = $Matches[1]
            if ($candidate -notmatch '^[A-Za-z0-9_-]{43}$') {
                throw 'The existing MFA_ENCRYPTION_KEY is invalid; refusing to replace an encryption key that may protect enrolled accounts.'
            }
            $standardBase64 = $candidate.Replace('-', '+').Replace('_', '/')
            $standardBase64 += '=' * ((4 - ($standardBase64.Length % 4)) % 4)
            $decodedKey = [Convert]::FromBase64String($standardBase64)
            $canonicalKey = ([Convert]::ToBase64String($decodedKey)).TrimEnd('=').Replace('+', '-').Replace('/', '_')
            [Array]::Clear($decodedKey, 0, $decodedKey.Length)
            if ($canonicalKey -ne $candidate) {
                throw 'The existing MFA_ENCRYPTION_KEY is not a canonical 32-byte base64url key.'
            }
            $existingMfaEncryptionKey = $candidate
            break
        }
    }
}

function New-DatabasePassword {
    $bytes = New-Object byte[] 36
    $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $generator.GetBytes($bytes)
        return [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
    }
    finally {
        $generator.Dispose()
        [Array]::Clear($bytes, 0, $bytes.Length)
    }
}

function New-MfaEncryptionKey {
    $bytes = New-Object byte[] 32
    $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $generator.GetBytes($bytes)
        return [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
    }
    finally {
        $generator.Dispose()
        [Array]::Clear($bytes, 0, $bytes.Length)
    }
}

function Invoke-PostgresSql {
    param(
        [Parameter(Mandatory = $true)][string]$Database,
        [Parameter(Mandatory = $true)][string]$Sql
    )

    $Sql | & $PsqlPath `
        --no-psqlrc `
        --set ON_ERROR_STOP=1 `
        --quiet `
        --host $HostName `
        --port $Port `
        --username $adminUser `
        --dbname $Database `
        --no-password

    if ($LASTEXITCODE -ne 0) {
        throw "PostgreSQL setup failed while configuring database '$Database' (psql exit code $LASTEXITCODE)."
    }
}

function New-ConnectionUrl {
    param(
        [Parameter(Mandatory = $true)][string]$Username,
        [Parameter(Mandatory = $true)][string]$Password,
        [Parameter(Mandatory = $true)][string]$Database,
        [switch]$SingleConnection
    )

    $url = "postgresql://${Username}:$([Uri]::EscapeDataString($Password))@${HostName}:${Port}/${Database}?schema=public"
    if ($SingleConnection) {
        $url += '&connection_limit=1'
    }
    return $url
}

try {
    $env:PGPASSWORD = $adminPassword

    Invoke-PostgresSql -Database 'postgres' -Sql 'SELECT 1;'
    $runtimePassword = New-DatabasePassword
    $migratorPassword = New-DatabasePassword
    $authRateLimitSecret = New-DatabasePassword
    $csrfSecret = New-DatabasePassword
    $mfaEncryptionKey = if ($existingMfaEncryptionKey) {
        $existingMfaEncryptionKey
    }
    else {
        New-MfaEncryptionKey
    }
    $runtimeUrl = New-ConnectionUrl -Username 'church_erp_runtime' -Password $runtimePassword -Database 'church_erp'
    $migratorUrl = New-ConnectionUrl -Username 'church_erp_migrator' -Password $migratorPassword -Database 'church_erp'
    $testRuntimeUrl = New-ConnectionUrl -Username 'church_erp_runtime' -Password $runtimePassword -Database 'church_erp_test' -SingleConnection

    $credentialEnvironment = @(
        "DATABASE_URL=`"$runtimeUrl`""
        "DIRECT_DATABASE_URL=`"$migratorUrl`""
        "TENANT_ISOLATION_TEST_DATABASE_URL=`"$testRuntimeUrl`""
        "AUTH_RATE_LIMIT_SECRET=`"$authRateLimitSecret`""
        "CSRF_SECRET=`"$csrfSecret`""
        "MFA_ENCRYPTION_KEY=`"$mfaEncryptionKey`""
        'CORS_ORIGINS="http://localhost:3000"'
        'PORT=4000'
    ) -join "`r`n"

    Set-Content -LiteralPath $environmentFile -Value $credentialEnvironment -Encoding ASCII
    $currentIdentity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    & icacls.exe $environmentFile /inheritance:r /grant:r "${currentIdentity}:(F)" | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not restrict the local .env file permissions.'
    }

    $roleSetupSql = @"
DO `$`$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'church_erp_migrator') THEN
        CREATE ROLE church_erp_migrator;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'church_erp_app') THEN
        CREATE ROLE church_erp_app;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'church_erp_runtime') THEN
        CREATE ROLE church_erp_runtime;
    END IF;
END
`$`$;
ALTER ROLE church_erp_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '$migratorPassword';
ALTER ROLE church_erp_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
ALTER ROLE church_erp_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '$runtimePassword';
GRANT church_erp_app TO church_erp_runtime;
SELECT format('CREATE DATABASE %I OWNER church_erp_migrator', database_name)
FROM (VALUES ('church_erp'), ('church_erp_test')) AS databases(database_name)
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = database_name)
\gexec
ALTER DATABASE church_erp OWNER TO church_erp_migrator;
ALTER DATABASE church_erp_test OWNER TO church_erp_migrator;
"@
    Invoke-PostgresSql -Database 'postgres' -Sql $roleSetupSql

    $rolesSql = Get-Content -LiteralPath $rolesScript -Raw
    Invoke-PostgresSql -Database 'church_erp' -Sql $rolesSql
    Invoke-PostgresSql -Database 'church_erp_test' -Sql $rolesSql

    Write-Output 'Local PostgreSQL roles and databases are ready.'
    Write-Output 'Credentials were generated locally and saved to the ignored .env file with user-only permissions.'
    Write-Output 'Development database: church_erp'
    Write-Output 'Tenant-isolation test database: church_erp_test'
}
finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    $adminPassword = $null
    $secureAdminPassword = $null
    $adminCredential = $null
    $runtimePassword = $null
    $migratorPassword = $null
    $authRateLimitSecret = $null
    $csrfSecret = $null
    $mfaEncryptionKey = $null
    $existingMfaEncryptionKey = $null
    $candidate = $null
    $standardBase64 = $null
    $canonicalKey = $null
}
