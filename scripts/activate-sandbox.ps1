# Dot-source this file: `. .\scripts\activate-sandbox.ps1`
# Puts the hackathon CLIs (tirion, omega, sonar-scanner-npm) on PATH for this shell only.
# Nothing is written to your user environment or PowerShell profile.
$repo = Split-Path -Parent $PSScriptRoot
if (-not $env:NIGHTSHIFT_SANDBOX) {
    $sibling = Join-Path (Split-Path -Parent $repo) '.nightshift-tools'
    $env:NIGHTSHIFT_SANDBOX = if (Test-Path $sibling) { $sibling } else { Join-Path $HOME '.nightshift-tools' }
}
$env:TIRION_HOME = Join-Path $env:NIGHTSHIFT_SANDBOX 'tirion-home'
$env:OMEGA_HOME = Join-Path $env:NIGHTSHIFT_SANDBOX 'omega-home'
$env:NPM_CONFIG_PREFIX = Join-Path $env:NIGHTSHIFT_SANDBOX 'npm-global'
$env:NPM_CONFIG_CACHE = Join-Path $env:NIGHTSHIFT_SANDBOX 'npm-cache'
$env:DO_NOT_TRACK = '1'
$env:PATH = "$env:NIGHTSHIFT_SANDBOX\bin;$env:NIGHTSHIFT_SANDBOX\npm-global;$env:PATH"

# Keys live in the sandbox, outside the repository. A value already set in the environment wins.
$secrets = Join-Path $env:NIGHTSHIFT_SANDBOX 'secrets.env'
if (Test-Path $secrets) {
    foreach ($line in Get-Content $secrets) {
        if ($line -match '^([A-Z0-9_]+)=(.+)$' -and -not [Environment]::GetEnvironmentVariable($Matches[1])) {
            [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2].Trim(), 'Process')
        }
    }
}
