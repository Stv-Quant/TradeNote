; Instalador de TradeNote (Inno Setup 6). Lo compila crear-instalador.bat.
#define AppVer GetEnv("TN_VERSION")
#if AppVer == ""
  #define AppVer "1.0"
#endif

[Setup]
AppId={{7E1B2C64-5A0D-4C1E-9B7A-TRADENOTE01}
AppName=TradeNote
AppVersion={#AppVer}
AppPublisher=TradeNote
DefaultDirName={localappdata}\Programs\TradeNote
DefaultGroupName=TradeNote
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\dist
OutputBaseFilename=TradeNote-Instalador
SetupIconFile=..\icons\tradenote.ico
UninstallDisplayIcon={app}\TradeNote.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Languages]
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "escritorio"; Description: "Crear acceso directo en el escritorio"; GroupDescription: "Accesos directos:"
Name: "inicio"; Description: "Abrir TradeNote al encender el PC (para que el celular y la sincronización funcionen siempre)"; GroupDescription: "Opcional:"; Flags: unchecked

[Files]
Source: "..\dist\TradeNote\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\TradeNote"; Filename: "{app}\TradeNote.exe"
Name: "{group}\Desinstalar TradeNote"; Filename: "{uninstallexe}"
Name: "{userdesktop}\TradeNote"; Filename: "{app}\TradeNote.exe"; Tasks: escritorio
Name: "{userstartup}\TradeNote"; Filename: "{app}\TradeNote.exe"; Tasks: inicio

[Run]
Filename: "{app}\TradeNote.exe"; Description: "Abrir TradeNote ahora"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/f /im TradeNote.exe"; Flags: runhidden; RunOnceId: "CerrarTradeNote"

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var R: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/f /im TradeNote.exe', '', SW_HIDE, ewWaitUntilTerminated, R);
  Result := '';
end;
