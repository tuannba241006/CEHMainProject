param(
    [ValidatePattern('^[a-z0-9][a-z0-9-]{0,31}$')]
    [string]$RunKey = ('team-' + (Get-Date -Format 'yyyyMMdd-HHmm'))
)

$ErrorActionPreference = 'Stop'
$demoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$demoCommand = Get-Command docker -ErrorAction SilentlyContinue
$demoDocker = if ($demoCommand) { $demoCommand.Source } else { 'C:/Users/ADMIN/AppData/Local/Programs/DockerDesktop/resources/bin/docker.exe' }
if (-not (Test-Path -LiteralPath $demoDocker)) { throw 'Docker CLI not found; use the existing Docker Desktop installation.' }

Push-Location -LiteralPath $demoRoot
try {
    $demoInspectionText = & $demoDocker compose exec -T app php scripts/ceh_demo_fixture.php inspect $RunKey
    if ($LASTEXITCODE -ne 0) { throw 'Local environment guard failed; no fixture prepared.' }
    $demoInspection = ($demoInspectionText -join "`n") | ConvertFrom-Json
    if ($demoInspection.database -ne 'ceh' -or $demoInspection.mail -ne 'smtp/mailpit') { throw 'Expected local ceh and Mailpit.' }

    $demoManifestText = & $demoDocker compose exec -T app php scripts/ceh_demo_fixture.php prepare $RunKey
    if ($LASTEXITCODE -ne 0) { throw 'Fixture preparation failed; do not blindly rerun with another key.' }
    $demoManifest = ($demoManifestText -join "`n") | ConvertFrom-Json
    if ($demoManifest.key -ne $RunKey -or -not $demoManifest.events.OPS) { throw 'Invalid fixture manifest.' }
    $demoSnapshotText = & $demoDocker compose exec -T app php scripts/ceh_demo_fixture.php snapshot $RunKey
    if ($LASTEXITCODE -ne 0) { throw 'Read-back failed; inspect the saved manifest before another preparation.' }
    $demoSnapshot = ($demoSnapshotText -join "`n") | ConvertFrom-Json
    # Keep ISO strings across PowerShell versions that automatically deserialize JSON dates.
    $demoServerIso = [regex]::Match(($demoSnapshotText -join "`n"), '"server_time"\s*:\s*"([^"]+)"').Groups[1].Value
    $demoRecommendedIso = [regex]::Match(($demoManifestText -join "`n"), '"ops_recommended_before"\s*:\s*"([^"]+)"').Groups[1].Value

    $demoEvidence = Join-Path $demoRoot ('.playwright-mcp/demo-runs/' + $RunKey)
    New-Item -ItemType Directory -Path $demoEvidence -Force | Out-Null
    ($demoInspectionText -join "`n") | Set-Content -LiteralPath (Join-Path $demoEvidence 'preflight.json') -Encoding utf8
    ($demoManifestText -join "`n") | Set-Content -LiteralPath (Join-Path $demoEvidence 'manifest.json') -Encoding utf8
    ($demoSnapshotText -join "`n") | Set-Content -LiteralPath (Join-Path $demoEvidence 'prepared-state.json') -Encoding utf8

    [pscustomobject]@{
        RunKey = $RunKey
        ServerTime = $demoServerIso
        Management = 'http://localhost:5173/#/organizer/events/' + $demoManifest.events.MANAGEMENT + '/edit'
        Kiosk = 'http://localhost:5173/#/organizer/kiosk/' + $demoManifest.events.OPS
        PostEventId = $demoManifest.events.POST
        StartRehearsalBefore = $demoRecommendedIso
        Manifest = Join-Path $demoEvidence 'manifest.json'
    } | Format-List
    if ([DateTimeOffset]::Parse($demoServerIso, [Globalization.CultureInfo]::InvariantCulture) -ge [DateTimeOffset]::Parse($demoRecommendedIso, [Globalization.CultureInfo]::InvariantCulture)) {
        Write-Warning 'This rehearsal key has an old Kiosk window. Inspect its state and prepare an explicit fresh RunKey for the next rehearsal.'
    }
    Write-Output 'Credentials are inherited from the existing seeder accounts; no password/session is exported. Seeded attendance and four historic feedback entries are preconditions.'
}
finally {
    Pop-Location
}
