Option Explicit

Dim fso, shell, scriptDir, projectRoot, nodeExe, hostScript, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
projectRoot = fso.GetParentFolderName(scriptDir)
hostScript = fso.BuildPath(projectRoot, "src\host.mjs")

nodeExe = "node.exe"

shell.CurrentDirectory = projectRoot
cmd = """" & nodeExe & """ """ & hostScript & """ --managed --ui-alert"
shell.Run cmd, 0, False

Set shell = Nothing
Set fso = Nothing
