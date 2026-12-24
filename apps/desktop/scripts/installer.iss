; The Windows download: one file that puts the game in the Start menu, for this user only, with no administrator password
; and no questions but one tick for a desktop shortcut. scripts/installer.mjs runs it:
;   ISCC /DVersion=1.0.0 /DBuild=5120 /DSource=<the packaged folder> /DOut=<folder> /DAllowed=arm64 /DOutputName=Billionaire-Kart-Setup-arm64 installer.iss
; A newer one installs over an older one. win-update.js runs it without a window when the player quits.
; AppId, the app id, and the CLSID never change: Windows and the installed copies go by them (main.js has the last two).
#define Name "Billionaire Kart"
#define Exe "Billionaire Kart.exe"
#define AppUserModelId "OkGoDoIt.BillionaireKart"
#define Toast "A5856508-F16C-4D5E-98AB-F3D59072ED1D"

[Setup]
AppId={{48EA019C-F836-435E-887C-77957E43C146}
AppName={#Name}
AppVersion={#Version}
AppVerName={#Name}
VersionInfoVersion={#Version}.{#Build}
VersionInfoOriginalFileName={#OutputName}.exe
AppPublisher=OkGoDoIt
AppPublisherURL=https://billionaire-kart.okgodoit.com/
AppSupportURL=https://billionaire-kart.okgodoit.com/support/
PrivilegesRequired=lowest
DefaultDirName={autopf}\{#Name}
ArchitecturesAllowed={#Allowed}
ArchitecturesInstallIn64BitMode={#Allowed}
MinVersion=10.0
DisableWelcomePage=yes
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
DisableFinishedPage=yes
ShowLanguageDialog=no
WizardStyle=modern
SetupIconFile=..\icons\icon.ico
UninstallDisplayIcon={app}\{#Exe}
UninstallDisplayName={#Name}
Compression=lzma2
SolidCompression=yes
CloseApplications=yes
; Electron holds these data files open while the game runs. Checking executable code also picks up
; Windows' x64 translation cache on ARM, which a per-user installer cannot and should not close.
CloseApplicationsFilter=app.asar,resources.pak,icudtl.dat,chrome_*.pak
RestartApplications=no
; An update waits for the player to quit. When that is because a newer Setup was opened by hand, only that one may go on
SetupMutex=OkGoDoIt.BillionaireKart.Setup
OutputDir={#Out}
OutputBaseFilename={#OutputName}

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"

[Messages]
en.ConfirmUninstall=Remove %1 from this PC?%n%nYour saved cups and replays will stay on this PC.

[CustomMessages]
en.DesktopShortcut=Create a desktop shortcut
#include AddBackslash(Out) + "installer-languages.iss"

[Tasks]
Name: "desktopicon"; Description: "{cm:DesktopShortcut}"

[InstallDelete]
; what an older version had and this one may not
Type: filesandordirs; Name: "{app}\resources"
Type: filesandordirs; Name: "{app}\locales"

[Files]
#ifdef ArmSource
; Both packages carry the same stamped game. Store it once. The Windows OS, not
; the browser or the setup stub, determines which native app and helper run.
Source: "{#Source}\resources\game\*"; DestDir: "{app}\resources\game"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Source}\*"; Excludes: "\resources\game\*"; DestDir: "{app}"; Check: not IsArm64; Flags: ignoreversion recursesubdirs createallsubdirs solidbreak
Source: "{#ArmSource}\*"; Excludes: "\resources\game\*"; DestDir: "{app}"; Check: IsArm64; Flags: ignoreversion recursesubdirs createallsubdirs solidbreak
#else
Source: "{#Source}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
#endif

[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{app}\{#Exe}"; AppUserModelID: "{#AppUserModelId}"; AppUserModelToastActivatorCLSID: "{#Toast}"
Name: "{autodesktop}\{#Name}"; Filename: "{app}\{#Exe}"; AppUserModelID: "{#AppUserModelId}"; AppUserModelToastActivatorCLSID: "{#Toast}"; Tasks: desktopicon

[Registry]
; invitations (bkart://): the app writes the same at every start, and only the uninstaller can take it away
Root: HKA; Subkey: "Software\Classes\bkart"; ValueType: string; ValueData: "URL:bkart"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\bkart"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKA; Subkey: "Software\Classes\bkart\shell\open\command"; ValueType: string; ValueData: """{app}\{#Exe}"" ""%1"""

[Run]
Filename: "{app}\{#Exe}"; Flags: nowait skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Code]
{ Close the installed game as its own X does, which keeps the save whole, and wait until every part of it has ended.
  Left to itself, Windows can meet those parts while they are ending, and then gives up on the whole update ("Some
  applications could not be shut down"). Force ends what is still there after twenty seconds. }
procedure CloseTheGame(Force: Boolean);
var Code: Integer; PowerShell, Rest: String;
begin
  { Store and Steam can have the same image name. Resolve only our own file
    using the working directory, without putting a user path in a command. }
  if not FileExists(ExpandConstant('{app}\{#Exe}')) then Exit;
  { Inno Setup 6 uses a 32-bit uninstaller. Use native PowerShell to read 64-bit process paths. }
  PowerShell := ExpandConstant('{sysnative}\WindowsPowerShell\v1.0\powershell.exe');
  if not FileExists(PowerShell) then PowerShell := ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe');
  if Force then Rest := 'foreach ($p in $apps) { if (!$p.HasExited) { $p.Kill(); [void]$p.WaitForExit(5000) } }; ';
  Log('Closing the installed game');
  if not Exec(PowerShell,
    '-NoProfile -NonInteractive -Command "' +
    '$exe = [IO.Path]::Combine([Environment]::CurrentDirectory, ''{#Exe}''); ' +
    '$apps = @(Get-Process -Name ''{#Name}'' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }); ' +
    'foreach ($p in $apps) { if ($p.MainWindowHandle -ne 0) { [void]$p.CloseMainWindow() } }; ' +
    '$end = [DateTime]::UtcNow.AddSeconds(20); ' +
    'foreach ($p in $apps) { [void]$p.WaitForExit([Math]::Max(0, [int]($end - [DateTime]::UtcNow).TotalMilliseconds)) }; ' + Rest +
    'exit @($apps | Where-Object { !$_.HasExited }).Count"',
    ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then
    Log(Format('Could not close the installed game (%d)', [Code]))
  else Log('The installed game is closed');
end;

{ An update without a window: nobody is asked, and the game is gone before Setup looks for programs in its way.
  Whatever could not be closed here is left to Setup, as before. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if WizardSilent then CloseTheGame(False);
end;

{ An update without a window (win-update.js). A player often quits the game and then turns the PC off: until all the files are
  in, Windows would run Setup again at the next sign-in. A game that was started meanwhile has left a file and gone. From here
  on a start is an ordinary one, so Setup makes up for it. }
procedure QuietStep(Step: TSetupStep);
var Update: String; Code: Integer;
begin
  Update := ExpandConstant('{userappdata}\{#Name}\update\');
  if Step = ssInstall then
    RegWriteStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\RunOnce', '{#Name}', '"' + ExpandConstant('{srcexe}') + '" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART')
  else if Step = ssPostInstall then
  begin
    DeleteFile(Update + 'setup.pid');
    if DeleteFile(Update + 'again') then Exec(ExpandConstant('{app}\{#Exe}'), '', '', SW_SHOWNORMAL, ewNoWait, Code);
  end;
end;

{ By hand: Setup found the game open, asked on its own page, and the player chose to have it closed. }
procedure CurStepChanged(Step: TSetupStep);
begin
  if WizardSilent then QuietStep(Step);
  { The files are in. An older update that was cut off must not come back over them, whichever way this one came. }
  if Step = ssPostInstall then RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\RunOnce', '{#Name}');
  if (Step <> ssInstall) or WizardSilent then Exit;
  if not (WizardForm.PreparingYesRadio.Visible and WizardForm.PreparingYesRadio.Checked) then Exit;
  WizardForm.StatusLabel.Caption := SetupMessage(msgStatusClosingApplications);
  CloseTheGame(False);
end;

{ Keep saves across uninstall and leave the Store cache alone. }
procedure ClearData(Folder: String);
var Found: TFindRec;
begin
  if FindFirst(Folder + '\*', Found) then
  try
    repeat
      if (Found.Name <> '.') and (Found.Name <> '..') and
         (CompareText(Found.Name, 'save') <> 0) and (CompareText(Found.Name, 'game-store') <> 0) then
        if Found.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0 then DelTree(Folder + '\' + Found.Name, True, True, True)
        else DeleteFile(Folder + '\' + Found.Name);
    until not FindNext(Found);
  finally
    FindClose(Found);
  end;
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
var Folder: String;
begin
  if Step = usUninstall then CloseTheGame(True);
  if Step = usPostUninstall then
  begin
    { where Electron named its crash helper }
    RegDeleteValue(HKCU, 'Software\Microsoft\Windows\Windows Error Reporting\RuntimeExceptionHelperModules', ExpandConstant('{app}\{#Name}_wer.dll'));
    Folder := ExpandConstant('{userappdata}\{#Name}');
    if not DirExists(Folder) then Exit;
    ClearData(Folder);
    RemoveDir(Folder);
  end;
end;
