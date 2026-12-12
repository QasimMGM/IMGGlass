; Installs into C:\Program Files\QasimMGM\IMGGlass (the QasimMGM folder is shared by all programs of the author)
!macro NSIS_HOOK_PREINSTALL
  StrCmp $INSTDIR "$PROGRAMFILES64\${PRODUCTNAME}" 0 +2
  StrCpy $INSTDIR "$PROGRAMFILES64\QasimMGM\${PRODUCTNAME}"
!macroend

; remove the shared QasimMGM folder only when it is empty (other programs may live there)
!macro NSIS_HOOK_POSTUNINSTALL
  RMDir "$PROGRAMFILES64\QasimMGM"
!macroend
