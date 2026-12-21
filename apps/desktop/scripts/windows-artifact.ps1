# Run from apps/desktop. Check the installer before handing it to a second runner or a release.
param([Parameter(Mandatory)][ValidateSet('x64','arm64','universal')][string]$Arch, [string]$Stage)
$ErrorActionPreference = 'Stop'
$record = "out/windows-build-$Arch.json"
$build = Get-Content -Raw -LiteralPath $record | ConvertFrom-Json
$expected = if ($Arch -eq 'x64') { 'Billionaire-Kart-Setup.exe' } else { "Billionaire-Kart-Setup-$Arch.exe" }
if ($build.name -cne $expected -or $build.arch -cne $Arch -or $build.commit -cne $env:SOURCE_SHA -or
    $build.build -ne [int](git rev-list --count HEAD) -or $build.mode -ne 'direct') { throw 'Wrong Windows build' }
$exe = Get-Item -LiteralPath "out/$expected"
$hash = (Get-FileHash -LiteralPath $exe.FullName -Algorithm SHA256).Hash
if ($exe.Length -ne $build.size -or $hash -ne $build.sha256) { throw 'Installer changed during testing' }
if ((Get-AuthenticodeSignature -LiteralPath $exe.FullName).Status -ne 'NotSigned') { throw 'Unexpected signature state' }
if ($Stage) {
  New-Item -ItemType Directory -Path $Stage | Out-Null
  Move-Item -LiteralPath $exe.FullName,$record -Destination $Stage
}
"Windows $Arch · build $($build.build) · $env:SOURCE_SHA · SHA-256 $hash" >> $env:GITHUB_STEP_SUMMARY
