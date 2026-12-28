Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor zlib
CRCCheck force
Name "Patter 淅语工作室 ${VERSION}"
OutFile "${NAME}"
InstallDir "$LOCALAPPDATA\Programs\PatterStudio-Xiyu"
InstallDirRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PatterStudio.Xiyu.x64" "InstallLocation"
VIProductVersion "${PEVERSION}"
VIAddVersionKey "ProductName" "Patter 淅语工作室"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "Patter 淅语工作室 · Windows x64 安装程序"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Patter"
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!define MUI_ICON "patter.ico"
!define MUI_UNICON "patter.ico"
!define MUI_WELCOMEPAGE_TITLE "安装 Patter 淅语工作室"
!define MUI_WELCOMEPAGE_TEXT "版本 ${VERSION} · Windows x64$\r$\n$\r$\n程序仅供当前账户使用，将在开始菜单和桌面创建快捷方式。请选择专用的本地目录，无需管理员权限。$\r$\n$\r$\n资料存放在安装目录下的 Preview-Data。便携版和其他安装的资料不会自动导入。升级前，请完全退出本安装目录中的工作室。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Patter-Studio.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动 Patter 淅语工作室"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "仅移除本安装的程序文件和快捷方式。会话、配置及其他用户文件将保留在原目录。请先退出工作室。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE "SimpChinese"
Var Mode
Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "需要 64 位 Windows。" /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
  StrCpy $Mode "user"
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/ISOLATED" $1
  IfErrors done
    StrCpy $Mode "isolated"
  done:
FunctionEnd

!macro Deploy command
  SetOutPath "$PLUGINSDIR"
  File "Deploy.exe"
  ExecWait '"$PLUGINSDIR\Deploy.exe" ${command} "$INSTDIR" "$Mode"' $0
  IfErrors failed
  StrCmp $0 0 done
  failed:
    SetErrorLevel 3
    Abort "操作未完成。请检查本地目录权限、可用空间与程序版本，并完全退出工作室后重试。"
  done:
!macroend

Section
  InitPluginsDir
  !include "payload.nsh"
  WriteUninstaller "$PLUGINSDIR\payload\Uninstall.exe"
  !insertmacro Deploy install
SectionEnd

Section "Uninstall"
  InitPluginsDir
  StrCpy $Mode "auto"
  !insertmacro Deploy remove
SectionEnd
