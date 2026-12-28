# Run the extracted distribution under a fresh standard account on the disposable CI host.
$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:PUBLIC 'Bjørns øvelser ÆØÅ'
$log = Join-Path $folder 'result.txt'
Expand-Archive -LiteralPath BrickStudio-Windows.zip -DestinationPath $folder
$exe = Join-Path $folder 'BrickStudio/BrickStudio.exe'
if ((Get-Item $exe).VersionInfo.ProductVersion -ne '1.0.0') { throw 'Unexpected app version' }
$user = 'StudioStudent'
$pass = ConvertTo-SecureString (([guid]::NewGuid().ToString()) + 'Az!2') -AsPlainText -Force
$account = New-LocalUser -Name $user -Password $pass
try {
    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $account
    $credential = [PSCredential]::new("$env:COMPUTERNAME\$user", $pass)
    $env:PATH = "$env:SystemRoot\system32;$env:SystemRoot"
    $env:PYTHONPATH = $null
    $env:PYTHONHOME = $null
    New-Item -ItemType File -Path $log | Out-Null
    icacls $folder /grant "${user}:(OI)(CI)RX"
    icacls $log /grant "${user}:M"
    $process = Start-Process -FilePath $exe -WorkingDirectory $folder -LoadUserProfile -Credential $credential `
        -ArgumentList '--offline-check', ('--log "{0}"' -f $log) -PassThru
    if (!$process.WaitForExit(180000)) { $process.Kill(); throw 'App timed out' }
    if ($process.ExitCode -ne 0) { throw "App exited with $($process.ExitCode)" }
} finally {
    if (Test-Path $log) { Get-Content -LiteralPath $log }
    Remove-LocalUser -Name $user
}
