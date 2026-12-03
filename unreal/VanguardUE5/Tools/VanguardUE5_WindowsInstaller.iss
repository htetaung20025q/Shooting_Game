; VANGUARD UE5 — Phase 9 Windows x64 Shipping Installer (Inno Setup 6)
#ifndef MyAppVersion
  #define MyAppVersion "0.9.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\Dist\Windows_Shipping\Windows"
#endif
#ifndef OutputDir
  #define OutputDir "..\Dist"
#endif

[Setup]
AppId={{8F6C2B7E-4B89-4F95-9F2C-5E41A6E98D11}
AppName=VANGUARD Tactical Realistic FPS
AppVersion={#MyAppVersion}
AppPublisher=VANGUARD Project
DefaultDirName={autopf}\VANGUARD
DefaultGroupName=VANGUARD
ArchitecturesInstallIn64BitMode=x64compatible
Compression=lzma2/fast
SolidCompression=yes
OutputDir={#OutputDir}
OutputBaseFilename=VANGUARD-UE5-{#MyAppVersion}-Win64-Setup
WizardStyle=modern
PrivilegesRequired=admin

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional icons:"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\VANGUARD"; Filename: "{app}\VanguardUE5.exe"
Name: "{commondesktop}\VANGUARD"; Filename: "{app}\VanguardUE5.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\VanguardUE5.exe"; Description: "Launch VANGUARD"; Flags: nowait postinstall skipifsilent
