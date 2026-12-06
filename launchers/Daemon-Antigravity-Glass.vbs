Option Explicit

Dim fso, shell, scriptDir, projectRoot, nodeExe, hostScript, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
projectRoot = fso.GetParentFolderName(scriptDir)
hostScript = fso.BuildPath(projectRoot, "src\host.mjs")

nodeExe = "node.exe"
If fso.FileExists(shell.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe")) Then
  ' Prefer PATH lookup via node.exe first; fallback only if needed
End If

shell.CurrentDirectory = projectRoot
cmd = """" & nodeExe & """ """ & hostScript & """ --daemon"
shell.Run cmd, 0, False

Set shell = Nothing
Set fso = Nothing
