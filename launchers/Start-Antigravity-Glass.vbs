Option Explicit

Dim fso, shell, scriptDir, projectRoot, nodeExe, hostScript, cmd
Dim cacheFile, ts, cachedPath, progFilesNode, localNode
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
projectRoot = fso.GetParentFolderName(scriptDir)
hostScript = fso.BuildPath(projectRoot, "src\host.mjs")

nodeExe = ""
cacheFile = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%\AntigravityLiquidGlass\node-path.txt")
If fso.FileExists(cacheFile) Then
  On Error Resume Next
  Set ts = fso.OpenTextFile(cacheFile, 1, False)
  If Err.Number = 0 Then
    cachedPath = Trim(Replace(Replace(ts.ReadLine, vbCr, ""), vbLf, ""))
    ts.Close
    If Len(cachedPath) > 0 And fso.FileExists(cachedPath) Then
      nodeExe = cachedPath
    End If
  End If
  Err.Clear
  On Error GoTo 0
End If

If Len(nodeExe) = 0 Then
  progFilesNode = shell.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe")
  localNode = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%\Programs\nodejs\node.exe")
  If fso.FileExists(progFilesNode) Then
    nodeExe = progFilesNode
  ElseIf fso.FileExists(localNode) Then
    nodeExe = localNode
  Else
    nodeExe = "node.exe"
  End If
End If

shell.CurrentDirectory = projectRoot
cmd = """" & nodeExe & """ """ & hostScript & """ --managed --ui-alert"
shell.Run cmd, 0, False

Set shell = Nothing
Set fso = Nothing
