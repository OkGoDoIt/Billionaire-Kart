; The Windows download: one file that puts the game in the Start menu, for this user only, with no administrator password
; and no questions but one tick for a desktop shortcut. scripts/installer.mjs runs it:
;   ISCC /DVersion=1.0.0 /DBuild=5120 /DSource=<the packaged folder> /DOut=<folder> installer.iss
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
AppPublisher=OkGoDoIt
AppPublisherURL=https://billionaire-kart.okgodoit.com/
AppSupportURL=https://billionaire-kart.okgodoit.com/support/
PrivilegesRequired=lowest
DefaultDirName={autopf}\{#Name}
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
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
OutputDir={#Out}
OutputBaseFilename=Billionaire-Kart-Setup

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
en.DesktopShortcut=Create a desktop shortcut
en.DeleteProgress=Delete your progress too?
#include AddBackslash(Out) + "installer-languages.iss"

[Tasks]
Name: "desktopicon"; Description: "{cm:DesktopShortcut}"

[InstallDelete]
; what an older version had and this one may not
Type: filesandordirs; Name: "{app}\resources"
Type: filesandordirs; Name: "{app}\locales"

[Files]
Source: "{#Source}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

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
procedure CloseTheGame;
var Code: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/im "{#Exe}"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  if Code = 0 then Sleep(2000);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/f /im "{#Exe}"', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

{ The player's folder: everything but the save goes, and the save only if they say so. }
procedure ClearData(Folder: String);
var Found: TFindRec;
begin
  if FindFirst(Folder + '\*', Found) then
  try
    repeat
      if (Found.Name <> '.') and (Found.Name <> '..') and (CompareText(Found.Name, 'save') <> 0) then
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
  if Step = usUninstall then CloseTheGame;
  if Step = usPostUninstall then
  begin
    { where Electron named its crash helper }
    RegDeleteValue(HKCU, 'Software\Microsoft\Windows\Windows Error Reporting\RuntimeExceptionHelperModules', ExpandConstant('{app}\{#Name}_wer.dll'));
    Folder := ExpandConstant('{userappdata}\{#Name}');
    if not DirExists(Folder) then Exit;
    ClearData(Folder);
    if DirExists(Folder + '\save') and not UninstallSilent then
      if MsgBox(CustomMessage('DeleteProgress'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then DelTree(Folder + '\save', True, True, True);
    RemoveDir(Folder);
  end;
end;
