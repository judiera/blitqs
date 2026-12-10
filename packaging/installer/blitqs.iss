; BlitQS server installer (Inno Setup 6). Built by packaging\package.ps1, which passes the version numbers
; and the dist folder:  ISCC /DAppVersion=2.0.0 /DAppBuild=28 /DDotnetVersion=9.0.23 /DDistDir=..\..\dist blitqs.iss
;
; Installs dist\BlitQS into Program Files\BlitQS, the .NET runtimes when missing, then runs tools\setup-server.ps1
; (database, configuration, Windows service, firewall). An update keeps the configuration and the data.
;
; Silent install: BlitQS-<Edition>-Setup.exe /VERYSILENT [/DB=embedded|external /DBHOST=... /DBPORT=3306 /DBNAME=qmsv2 /DBUSER=... /DBPASSWORD=...]
;                 Pro only: [/LICENCE=C:\path\licence.json]  copies the licence key to C:\ProgramData\BlitQS\licence\licence.json
;
; Edition (/DEdition=Pro|Community): which folder is installed (dist\BlitQS-Pro or dist\BlitQS-Community) and the
; installer's name. Both editions have the same AppId: installing Pro over Community (or back) updates in place.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef AppBuild
  #define AppBuild "0"
#endif
#ifndef DotnetVersion
  #define DotnetVersion "9.0.0"
#endif
#ifndef DistDir
  #define DistDir "..\..\dist"
#endif
#ifndef Edition
  #define Edition "Pro"
#endif
#define SourceDir DistDir + "\BlitQS-" + Edition

#define DesktopRuntime "windowsdesktop-runtime-" + DotnetVersion + "-win-x64.exe"
#define AspNetRuntime "aspnetcore-runtime-" + DotnetVersion + "-win-x64.exe"

[Setup]
AppId={{8F3C2A51-6B7E-4D2A-9C1E-5A4B3D2C1E0F}
AppName=BlitQS
AppVersion={#AppVersion}
AppVerName=BlitQS {#Edition} {#AppVersion} (build {#AppBuild})
VersionInfoVersion={#AppVersion}.{#AppBuild}
VersionInfoProductName=BlitQS {#Edition}
VersionInfoProductTextVersion={#AppVersion} build {#AppBuild}
AppPublisher=BlitQS
DefaultDirName={autopf}\BlitQS
DefaultGroupName=BlitQS
DisableProgramGroupPage=yes
; Same AppId as the copies installed under the old name QMS: they are updated, but into Program Files\BlitQS
UsePreviousAppDir=no
UsePreviousGroup=no
OutputDir={#DistDir}\installer
OutputBaseFilename=BlitQS-{#Edition}-Setup-{#AppVersion}-build{#AppBuild}
Compression=lzma2/max
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
MinVersion=10.0
WizardStyle=modern
SetupLogging=yes
CloseApplications=yes
UninstallDisplayName=BlitQS {#Edition} {#AppVersion} (build {#AppBuild})
UninstallDisplayIcon={app}\tray\BlitQSTray.exe
#if Edition == "Pro"
; The Pro licence agreement must be accepted (Community: AGPL, nothing to accept for use)
LicenseFile={#SourceDir}\EULA-PRO.txt
#endif

[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
fr.DbTitle=Base de données
fr.DbSubtitle=Où BlitQS enregistre ses données.
fr.DbPrompt=Choisissez la base de données de BlitQS :
fr.DbEmbedded=Installer la base de données intégrée (MariaDB, recommandé)
fr.DbExternal=Utiliser un serveur MySQL ou MariaDB existant
fr.DbExtTitle=Serveur de base de données
fr.DbExtSubtitle=Connexion au serveur MySQL ou MariaDB existant.
fr.DbExtPrompt=La base est créée si elle n'existe pas encore.
fr.DbHost=Serveur :
fr.DbPort=Port :
fr.DbName=Base de données :
fr.DbUser=Utilisateur :
fr.DbPassword=Mot de passe :
fr.DbBadPort=Le port doit être un nombre entre 1 et 65535.
fr.DbNoHost=Indiquez le serveur et l'utilisateur.
fr.StatusRuntime=Installation du runtime .NET %1...
fr.StatusSetup=Configuration du serveur BlitQS (base de données, service)...
fr.SetupFailed=La configuration du serveur BlitQS a échoué.%n%nLe journal est dans %1.%n%nCorrigez le problème, puis relancez l'installation.
fr.RuntimeFailed=Le runtime .NET %1 n'a pas pu être installé (code %2). BlitQS Tray et l'impression ne démarreront pas sans lui.
fr.StartTray=Démarrer BlitQS Tray
fr.OpenAdmin=Ouvrir l'administration (premier réglage)
fr.AdminShortcut=BlitQS Administration
fr.ManualShortcut=Manuel utilisateur BlitQS
fr.LicenseShortcut=Licence BlitQS
fr.DesktopIcon=Raccourci « BlitQS Administration » sur le bureau
fr.RemoveData=Supprimer aussi les données de BlitQS (base de données intégrée, réglages, logos, journaux) ?%n%nChoisissez Non pour les garder, par exemple avant une réinstallation.
en.DbTitle=Database
en.DbSubtitle=Where BlitQS stores its data.
en.DbPrompt=Choose the BlitQS database:
en.DbEmbedded=Install the embedded database (MariaDB, recommended)
en.DbExternal=Use an existing MySQL or MariaDB server
en.DbExtTitle=Database server
en.DbExtSubtitle=Connection to the existing MySQL or MariaDB server.
en.DbExtPrompt=The database is created if it does not exist yet.
en.DbHost=Server:
en.DbPort=Port:
en.DbName=Database:
en.DbUser=User:
en.DbPassword=Password:
en.DbBadPort=The port must be a number between 1 and 65535.
en.DbNoHost=Enter the server and the user.
en.StatusRuntime=Installing the .NET %1 runtime...
en.StatusSetup=Configuring the BlitQS server (database, service)...
en.SetupFailed=The BlitQS server setup failed.%n%nThe log is in %1.%n%nFix the problem, then run the installer again.
en.RuntimeFailed=The .NET %1 runtime could not be installed (code %2). BlitQS Tray and printing will not start without it.
en.StartTray=Start BlitQS Tray
en.OpenAdmin=Open the administration (first setup)
en.AdminShortcut=BlitQS Administration
en.ManualShortcut=BlitQS user manual
en.LicenseShortcut=BlitQS license
en.DesktopIcon="BlitQS Administration" shortcut on the desktop
en.RemoveData=Also delete the BlitQS data (embedded database, settings, logos, logs)?%n%nChoose No to keep them, for example before reinstalling.

[Tasks]
Name: "desktopicon"; Description: "{cm:DesktopIcon}"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion
Source: "{#DistDir}\prereqs\{#DesktopRuntime}"; DestDir: "{tmp}"; Flags: deleteafterinstall
Source: "{#DistDir}\prereqs\{#AspNetRuntime}"; DestDir: "{tmp}"; Flags: deleteafterinstall

[INI]
Filename: "{group}\{cm:AdminShortcut}.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://localhost:3001/"
Filename: "{commondesktop}\{cm:AdminShortcut}.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://localhost:3001/"; Tasks: desktopicon

[Icons]
Name: "{group}\BlitQS Tray"; Filename: "{app}\tray\BlitQSTray.exe"
Name: "{group}\{cm:ManualShortcut}"; Filename: "{app}\manual\manuel-utilisateur.html"; Languages: fr
Name: "{group}\{cm:ManualShortcut}"; Filename: "{app}\manual\manuel-utilisateur-en.html"; Languages: en
#if Edition == "Pro"
Name: "{group}\{cm:LicenseShortcut}"; Filename: "{app}\EULA-PRO.txt"
#else
Name: "{group}\{cm:LicenseShortcut}"; Filename: "{app}\LICENSE.txt"
#endif
Name: "{commonstartup}\BlitQS Tray"; Filename: "{app}\tray\BlitQSTray.exe"

[Run]
Filename: "{app}\tray\BlitQSTray.exe"; Description: "{cm:StartTray}"; Flags: postinstall nowait runasoriginaluser skipifsilent
; Silent install or update: CurStepChanged starts the tray again after the server setup (a [Run] entry would
; start it before ssPostInstall, and the tray would start the service while the setup updates it)
Filename: "http://localhost:3001/login?next=/setup"; Description: "{cm:OpenAdmin}"; Flags: postinstall shellexec nowait runasoriginaluser skipifsilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/IM BlitQSTray.exe /F"; Flags: runhidden; RunOnceId: "StopTray"
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\tools\uninstall-server.ps1"" {code:UninstallArgs}"; Flags: runhidden waituntilterminated; RunOnceId: "RemoveServices"

[InstallDelete]
; Pro modules and Pro-only programs are copied again by the Pro edition; the Community edition removes them
Type: filesandordirs; Name: "{app}\server\pro"
Type: filesandordirs; Name: "{app}\agent"
Type: files; Name: "{app}\apps\screen\blitqs-windows.exe"
Type: files; Name: "{app}\apps\screen\blitqs-android.apk"
Type: filesandordirs; Name: "{app}\apps\admin\static"
Type: files; Name: "{app}\EULA-PRO.txt"
; Shortcuts of a copy installed under the old name QMS
Type: filesandordirs; Name: "{commonprograms}\QMS"
Type: files; Name: "{commonstartup}\QMS Tray.lnk"
Type: files; Name: "{commondesktop}\QMS Administration.url"

[UninstallDelete]
Type: files; Name: "{group}\{cm:AdminShortcut}.url"
Type: files; Name: "{commondesktop}\{cm:AdminShortcut}.url"

[Code]
var
  DbPage: TInputOptionWizardPage;
  ExtPage: TInputQueryWizardPage;
  RemoveData: Boolean;
  SetupFailed: Boolean;

function DataDir(): String;
begin
  Result := ExpandConstant('{commonappdata}\BlitQS');
end;

{ An existing configuration means an update: the database is already set up. C:\ProgramData\QMS is a copy
  installed under the old name; setup-server.ps1 moves it to C:\ProgramData\BlitQS. }
function IsUpdate(): Boolean;
begin
  Result := FileExists(DataDir() + '\config\server.env') or
    FileExists(ExpandConstant('{commonappdata}\QMS\config\server.env'));
end;

function UseExternalDb(): Boolean;
begin
  Result := DbPage.SelectedValueIndex = 1;
end;

procedure InitializeWizard();
begin
  DbPage := CreateInputOptionPage(wpSelectTasks, CustomMessage('DbTitle'), CustomMessage('DbSubtitle'),
    CustomMessage('DbPrompt'), True, False);
  DbPage.Add(CustomMessage('DbEmbedded'));
  DbPage.Add(CustomMessage('DbExternal'));
  if ExpandConstant('{param:DB|embedded}') = 'external' then DbPage.SelectedValueIndex := 1
  else DbPage.SelectedValueIndex := 0;

  ExtPage := CreateInputQueryPage(DbPage.ID, CustomMessage('DbExtTitle'), CustomMessage('DbExtSubtitle'),
    CustomMessage('DbExtPrompt'));
  ExtPage.Add(CustomMessage('DbHost'), False);
  ExtPage.Add(CustomMessage('DbPort'), False);
  ExtPage.Add(CustomMessage('DbName'), False);
  ExtPage.Add(CustomMessage('DbUser'), False);
  ExtPage.Add(CustomMessage('DbPassword'), True);
  ExtPage.Values[0] := ExpandConstant('{param:DBHOST|localhost}');
  ExtPage.Values[1] := ExpandConstant('{param:DBPORT|3306}');
  ExtPage.Values[2] := ExpandConstant('{param:DBNAME|qmsv2}');
  ExtPage.Values[3] := ExpandConstant('{param:DBUSER|root}');
  ExtPage.Values[4] := ExpandConstant('{param:DBPASSWORD|}');
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if (PageID = DbPage.ID) and IsUpdate() then Result := True;
  if (PageID = ExtPage.ID) and (IsUpdate() or not UseExternalDb()) then Result := True;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Port: Integer;
begin
  Result := True;
  if CurPageID = ExtPage.ID then
  begin
    Port := StrToIntDef(Trim(ExtPage.Values[1]), 0);
    if (Port < 1) or (Port > 65535) then
    begin
      MsgBox(CustomMessage('DbBadPort'), mbError, MB_OK);
      Result := False;
    end
    else if (Trim(ExtPage.Values[0]) = '') or (Trim(ExtPage.Values[3]) = '') then
    begin
      MsgBox(CustomMessage('DbNoHost'), mbError, MB_OK);
      Result := False;
    end;
  end;
end;

{ Update: stop what runs from the program folder so its files can be replaced. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/IM BlitQSTray.exe /F', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(ExpandConstant('{sys}\net.exe'), 'stop BlitQSServer', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(ExpandConstant('{sys}\net.exe'), 'stop BlitQSMariaDB /y', '', SW_HIDE, ewWaitUntilTerminated, Code);
  { Copy installed under the old name QMS }
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/IM QmsTray.exe /F', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(ExpandConstant('{sys}\net.exe'), 'stop QMSServer', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(ExpandConstant('{sys}\net.exe'), 'stop QMSMariaDB /y', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := '';
end;

{ True when no 9.x version of this shared framework is installed. }
function NeedsRuntime(Framework: String): Boolean;
var
  Find: TFindRec;
begin
  Result := not FindFirst(ExpandConstant('{commonpf64}\dotnet\shared\') + Framework + '\9.*', Find);
  if not Result then FindClose(Find);
end;

procedure InstallRuntime(Framework, FileName, Title: String);
var
  Code: Integer;
begin
  if not NeedsRuntime(Framework) then Exit;
  WizardForm.StatusLabel.Caption := FmtMessage(CustomMessage('StatusRuntime'), [Title]);
  Exec(ExpandConstant('{tmp}\') + FileName, '/install /quiet /norestart', '', SW_HIDE, ewWaitUntilTerminated, Code);
  { 3010 = done, restart pending; 1638 = a newer version is already there }
  if (Code <> 0) and (Code <> 3010) and (Code <> 1638) then
    SuppressibleMsgBox(FmtMessage(CustomMessage('RuntimeFailed'), [Title, IntToStr(Code)]), mbError, MB_OK, IDOK);
end;

function PowerShellExe(): String;
begin
  Result := ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe');
end;

function Quote(S: String): String;
begin
  Result := '"' + S + '"';
end;

procedure RunServerSetup();
var
  Args, PasswordFile: String;
  Code: Integer;
begin
  Args := '-NoProfile -ExecutionPolicy Bypass -File ' + Quote(ExpandConstant('{app}\tools\setup-server.ps1'));
  if not IsUpdate() and UseExternalDb() then
  begin
    PasswordFile := ExpandConstant('{tmp}\dbpassword.txt');
    SaveStringToFile(PasswordFile, ExtPage.Values[4], False);
    Args := Args + ' -Database external -DbHost ' + Quote(Trim(ExtPage.Values[0])) +
      ' -DbPort ' + Trim(ExtPage.Values[1]) + ' -DbName ' + Quote(Trim(ExtPage.Values[2])) +
      ' -DbUser ' + Quote(Trim(ExtPage.Values[3])) + ' -DbPasswordFile ' + Quote(PasswordFile);
  end;
  WizardForm.StatusLabel.Caption := CustomMessage('StatusSetup');
  Log('Server setup: powershell.exe ' + Args);
  if not Exec(PowerShellExe(), Args, '', SW_HIDE, ewWaitUntilTerminated, Code) then Code := -1;
  Log('Server setup exit code: ' + IntToStr(Code));
  if Code <> 0 then
  begin
    SetupFailed := True;
    SuppressibleMsgBox(FmtMessage(CustomMessage('SetupFailed'), [DataDir() + '\logs']), mbCriticalError, MB_OK, IDOK);
  end;
end;

{ Pro: /LICENCE=<file> installs the licence key (the admin can also do it on About › BlitQS Pro licence) }
procedure CopyLicence();
var
  Src, Dir: String;
begin
  Src := ExpandConstant('{param:LICENCE|}');
  if ('{#Edition}' <> 'Pro') or (Src = '') then Exit;
  if not FileExists(Src) then
  begin
    Log('Licence file not found: ' + Src);
    Exit;
  end;
  Dir := ExpandConstant('{commonappdata}\BlitQS\licence');
  ForceDirectories(Dir);
  if FileCopy(Src, Dir + '\licence.json', False) then Log('Licence installed from ' + Src)
  else Log('Could not copy the licence from ' + Src);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if CurStep = ssPostInstall then
  begin
    CopyLicence();
    WizardForm.ProgressGauge.Style := npbstMarquee;
    InstallRuntime('Microsoft.WindowsDesktop.App', '{#DesktopRuntime}', '{#DotnetVersion} Desktop');
    InstallRuntime('Microsoft.AspNetCore.App', '{#AspNetRuntime}', '{#DotnetVersion} ASP.NET Core');
    RunServerSetup();
    { Silent install or update: the tray was closed to replace its files, start it again (it runs the print
      service). Only now: started earlier, it would start the service while the server setup updates it. }
    if WizardSilent() then
      ExecAsOriginalUser(ExpandConstant('{app}\tray\BlitQSTray.exe'), '', '', SW_SHOWNORMAL, ewNoWait, Code);
    WizardForm.ProgressGauge.Style := npbstNormal;
  end;
end;

{ Exit code 1 for a silent install whose server setup failed }
function GetCustomSetupExitCode(): Integer;
begin
  if SetupFailed then Result := 1 else Result := 0;
end;

function InitializeUninstall(): Boolean;
begin
  RemoveData := False;
  if not UninstallSilent() then
    RemoveData := MsgBox(CustomMessage('RemoveData'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
  Result := True;
end;

function UninstallArgs(Param: String): String;
begin
  if RemoveData then Result := '-RemoveData' else Result := '';
end;
