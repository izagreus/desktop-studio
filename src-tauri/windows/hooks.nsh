; Desktop Studio installer hooks (Tauri NSIS).
; On uninstall, remove the "Start with Windows" entry the app created for this user,
; and the Startup-apps toggle Windows keeps for it.
!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Desktop Studio"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Desktop Studio"
!macroend
