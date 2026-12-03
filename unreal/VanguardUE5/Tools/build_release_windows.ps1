<#
.SYNOPSIS
    VANGUARD UE5 — Phase 9 Windows (Win64) Build, Archive & Installer Automation.
.EXAMPLE
    .\Tools\build_release_windows.ps1 -Config All -UeRoot "C:\Program Files\Epic Games\UE_5.4"
    .\Tools\build_release_windows.ps1 -Config Shipping -DryRun
#>
[CmdletBinding()]
param(
    [ValidateSet("Development", "Shipping", "All")]
    [string]$Config = "All",
    [string]$UeRoot = "C:\Program Files\Epic Games\UE_5.4",
    [string]$VersionTag = "0.9.0",
    [string]$InnoCompiler = "C:\Program Files (x86)\Inno Setup 6\ISCC.exe",
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$ProjectDir = Resolve-Path (Join-Path $PSScriptRoot "..")
$UProject = Join-Path $ProjectDir "VanguardUE5.uproject"
$DistDir = Join-Path $ProjectDir "Dist"
$RunUat = Join-Path $UeRoot "Engine\Build\BatchFiles\RunUAT.bat"
$IssScript = Join-Path $PSScriptRoot "VanguardUE5_WindowsInstaller.iss"

function Invoke-Step([string]$Executable, [string[]]$Arguments) {
    Write-Host "[CMD] `"$Executable`" $($Arguments -join ' ')"
    if (-not $DryRun) {
        & $Executable @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "Command failed with exit code $LASTEXITCODE: $Executable"
        }
    }
}

if (-not (Test-Path $UProject)) { throw "Missing $UProject" }
if (-not $DryRun -and -not (Test-Path $RunUat)) {
    throw "RunUAT.bat not found at $RunUat. Pass -UeRoot or -DryRun."
}
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

$ConfigsToBuild = if ($Config -eq "All") { @("Development", "Shipping") } else { @($Config) }

foreach ($Cfg in $ConfigsToBuild) {
    $OutDir = Join-Path $DistDir "Windows_$Cfg"
    Write-Host "==> Building Windows x64 Client ($Cfg)"
    Invoke-Step $RunUat @(
        "BuildCookRun",
        "-project=$UProject",
        "-noP4",
        "-platform=Win64",
        "-clientconfig=$Cfg",
        "-cook",
        "-allmaps",
        "-build",
        "-stage",
        "-pak",
        "-archive",
        "-archivedirectory=$OutDir",
        "-utf8output"
    )

    if ($Cfg -eq "Shipping") {
        $ZipPath = Join-Path $DistDir "VANGUARD-UE5-$VersionTag-Win64.zip"
        Write-Host "==> Packaging portable Win64 distribution archive: $ZipPath"
        if (-not $DryRun) {
            if (Test-Path $ZipPath) { Remove-Item $ZipPath -Force }
            Compress-Archive -Path (Join-Path $OutDir "Windows\*") -DestinationPath $ZipPath
            $Hash = (Get-FileHash -Algorithm SHA256 $ZipPath).Hash
            "$Hash  $(Split-Path -Leaf $ZipPath)" | Out-File -Encoding ascii "$ZipPath.sha256"
        }

        if (Test-Path $InnoCompiler) {
            Write-Host "==> Building Windows Installer via Inno Setup"
            Invoke-Step $InnoCompiler @("/DMyAppVersion=$VersionTag", "/DSourceDir=$OutDir\Windows", "/DOutputDir=$DistDir", $IssScript)
        } else {
            Write-Host "[INFO] Inno Setup not installed at $InnoCompiler — portable Win64 ZIP generated; install Inno Setup 6 to emit EXE installer."
        }
    }
}

Write-Host "==> Windows build pipeline complete (DryRun=$DryRun, Config=$Config)"
