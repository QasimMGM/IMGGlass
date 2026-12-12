; Installs into C:\Program Files\QasimMGM\IMGGlass (the QasimMGM folder is shared by all programs of the author).
; The default folder is changed just before the first installer page is shown, so the folder page shows the right path.
!define MUI_CUSTOMFUNCTION_GUIINIT IMGGlassSetDir

Function IMGGlassSetDir
  StrCmp $INSTDIR "$PROGRAMFILES64\IMGGlass" 0 +2
  StrCpy $INSTDIR "$PROGRAMFILES64\QasimMGM\IMGGlass"
FunctionEnd

; remove the shared QasimMGM folder only when it is empty (other programs may live there)
!macro NSIS_HOOK_POSTUNINSTALL
  RMDir "$PROGRAMFILES64\QasimMGM"
!macroend
