$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$repositoryRoot = Split-Path -Parent $PSScriptRoot
$environmentFile = Join-Path $repositoryRoot '.env'
if (-not (Test-Path -LiteralPath $environmentFile)) {
    throw 'The local .env file is missing. Run .\scripts\setup-local-postgres.ps1 first.'
}

& git -C $repositoryRoot check-ignore --quiet .env
if ($LASTEXITCODE -ne 0) {
    throw 'The repository does not ignore .env; refusing to write SMTP credentials.'
}

Write-Output 'This replaces the email settings in the ignored .env with local Mailtrap sandbox settings and removes unused standalone SMTP fields.'
if ((Read-Host 'Type MAILTRAP to continue') -cne 'MAILTRAP') {
    throw 'Mailtrap sandbox configuration was not changed.'
}

$smtpUsername = Read-Host 'Mailtrap SMTP username'
if ([string]::IsNullOrWhiteSpace($smtpUsername)) {
    throw 'A Mailtrap SMTP username is required.'
}

$securePassword = Read-Host 'Mailtrap SMTP password' -AsSecureString
if ($securePassword.Length -eq 0) {
    $securePassword.Dispose()
    throw 'A Mailtrap SMTP password is required.'
}

$pointer = [IntPtr]::Zero
$plainPassword = $null
try {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
    $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    $username = [Uri]::EscapeDataString($smtpUsername)
    $password = [Uri]::EscapeDataString($plainPassword)

    $settings = @{
        SMTP_URL       = "smtp://${username}:${password}@sandbox.smtp.mailtrap.io:2525"
        EMAIL_FROM     = 'Church ERP <noreply@example.test>'
        PUBLIC_APP_URL = 'http://localhost:3000'
    }

    $seen = @{}
    $updatedLines = @(
        foreach ($line in Get-Content -LiteralPath $environmentFile) {
            if ($line -cmatch '^\s*(Host|Port|Username|Password|Auth|TLS)\s*=') {
                continue
            }
            if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=') {
                $key = $Matches[1]
                if ($settings.ContainsKey($key)) {
                    $seen[$key] = $true
                    '{0}="{1}"' -f $key, $settings[$key]
                } else {
                    $line
                }
            } else {
                $line
            }
        }
    )

    foreach ($key in $settings.Keys) {
        if (-not $seen.ContainsKey($key)) {
            $updatedLines += '{0}="{1}"' -f $key, $settings[$key]
        }
    }

    $currentIdentity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    & icacls.exe $environmentFile /inheritance:r /grant:r "${currentIdentity}:(F)" | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not restrict the local .env file permissions.'
    }

    Set-Content -LiteralPath $environmentFile -Value $updatedLines -Encoding ASCII
    Write-Output 'Mailtrap sandbox settings saved to the ignored .env. No credentials were printed.'
} finally {
    if ($pointer -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    }
    $plainPassword = $null
    $password = $null
    $securePassword.Dispose()
}
