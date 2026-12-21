; Keep PATH out of NSIS strings. ReadRegStr returns "" for oversized values.
!define DOGLOG_PATH_SCRIPT "${__FILEDIR__}\update-path.ps1"

!macro UpdateDogLogPath action
  InitPluginsDir
  File "/oname=$PLUGINSDIR\update-path.ps1" "${DOGLOG_PATH_SCRIPT}"
  nsExec::Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\update-path.ps1" ${action} "$INSTDIR\bin"'
  Pop $0
  ${If} $0 == 0
    SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000
  ${Else}
    DetailPrint "Could not update the user PATH for $INSTDIR\bin"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro UpdateDogLogPath Add
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    !insertmacro UpdateDogLogPath Remove
  ${EndIf}
!macroend
