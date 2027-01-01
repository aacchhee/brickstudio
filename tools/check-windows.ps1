# Run the extracted distribution under a fresh standard account on the disposable CI host.
$ErrorActionPreference = 'Stop'
# Explorer can propagate the Internet zone from a downloaded ZIP to each file.
$folder = Join-Path $env:PUBLIC 'Bjørns øvelser ÆØÅ'
$log = Join-Path $folder 'result.txt'
$zone = "[ZoneTransfer]`r`nZoneId=3`r`n"
Set-Content -LiteralPath BrickStudio-Windows.zip -Stream Zone.Identifier -Value $zone
Expand-Archive -LiteralPath BrickStudio-Windows.zip -DestinationPath $folder
$exe = Join-Path $folder 'BrickStudio.exe'
if (@(Get-ChildItem -LiteralPath $folder -Force).Count -ne 1) { throw 'Expected one self-contained executable' }
Set-Content -LiteralPath $exe -Stream Zone.Identifier -Value $zone
if ((Get-Content -LiteralPath $exe -Stream Zone.Identifier) -notcontains 'ZoneId=3') {
    throw 'Missing download metadata'
}
$version = (Select-String -Path pyproject.toml -Pattern '^version = "(.+)"').Matches[0].Groups[1].Value
if ((Get-Item $exe).VersionInfo.ProductVersion -ne $version) { throw 'Unexpected app version' }
$user = 'StudioStudent'
$pass = ConvertTo-SecureString (([guid]::NewGuid().ToString()) + 'Az!2') -AsPlainText -Force
$account = New-LocalUser -Name $user -Password $pass
try {
    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $account
    $credential = [PSCredential]::new("$env:COMPUTERNAME\$user", $pass)
    $env:PATH = "$env:SystemRoot\system32;$env:SystemRoot"
    $env:PYTHONPATH = $null
    $env:PYTHONHOME = $null
    # Start-Process can inherit the build account's private TEMP even with
    # -LoadUserProfile. Give the test account its own writable temporary folder.
    $scratch = Join-Path $folder 'Temporary files'
    New-Item -ItemType Directory -Path $scratch | Out-Null
    icacls $scratch /grant "${user}:(OI)(CI)M"
    $env:TEMP = $scratch
    $env:TMP = $scratch
    New-Item -ItemType File -Path $log | Out-Null
    icacls $folder /grant "${user}:(OI)(CI)RX"
    icacls $log /grant "${user}:M"
    # A one-file app unpacks to a new temporary directory on every launch.
    # Keep only the WebView2 profile between the two executions.
    $profileDir = Join-Path $folder 'Test profile'
    New-Item -ItemType Directory -Path $profileDir | Out-Null
    icacls $profileDir /grant "${user}:(OI)(CI)M"
    foreach ($attempt in 1, 2) {
        $arguments = @('--offline-check', ('--log "{0}"' -f $log), ('--check-profile "{0}"' -f $profileDir))
        if ($attempt -eq 2) { $arguments += '--reopen' }
        $process = Start-Process -FilePath $exe -WorkingDirectory $folder -LoadUserProfile -Credential $credential `
            -ArgumentList $arguments -PassThru
        if (!$process.WaitForExit(240000)) { $process.Kill(); throw 'App timed out' }
        if ($process.ExitCode -ne 0) { throw "App exited with $($process.ExitCode)" }
        if ($attempt -eq 1) { Get-Content -LiteralPath $log }
    }
} finally {
    if (Test-Path $log) { Get-Content -LiteralPath $log }
    Remove-LocalUser -Name $user
}
