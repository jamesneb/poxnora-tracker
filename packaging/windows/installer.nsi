Unicode true
!include "MUI2.nsh"

!define NAME "Pox Nora Tracker"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\PoxNoraTracker"

Name "${NAME}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\${NAME}"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION StartNow
!define MUI_FINISHPAGE_RUN_TEXT "Start ${NAME} now"
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\Read me.txt"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Show the Read me"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function StartNow
  Exec '"$SYSDIR\wscript.exe" "$INSTDIR\start.vbs"'
FunctionEnd

Section
  IfFileExists "$INSTDIR\stop.vbs" 0 +2
    ExecWait '"$SYSDIR\wscript.exe" "$INSTDIR\stop.vbs"'
  RMDir /r "$INSTDIR\app"
  SetOutPath "$INSTDIR"
  File /r "${SOURCE}\*"
  CreateDirectory "$SMPROGRAMS\${NAME}"
  CreateShortcut "$SMPROGRAMS\${NAME}\${NAME}.lnk" "$SYSDIR\wscript.exe" '"$INSTDIR\start.vbs"' "$INSTDIR\runtime\node.exe" 0
  CreateShortcut "$SMPROGRAMS\${NAME}\Stop ${NAME}.lnk" "$SYSDIR\wscript.exe" '"$INSTDIR\stop.vbs"'
  CreateShortcut "$SMPROGRAMS\${NAME}\Read me.lnk" "$INSTDIR\Read me.txt"
  CreateShortcut "$DESKTOP\${NAME}.lnk" "$SYSDIR\wscript.exe" '"$INSTDIR\start.vbs"' "$INSTDIR\runtime\node.exe" 0
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "${NAME}"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  ExecWait '"$SYSDIR\wscript.exe" "$INSTDIR\stop.vbs"'
  Delete "$DESKTOP\${NAME}.lnk"
  RMDir /r "$SMPROGRAMS\${NAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${KEY}"
SectionEnd
