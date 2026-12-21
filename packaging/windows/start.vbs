Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
here = files.GetParentFolderName(WScript.ScriptFullName)
data = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Pox Nora Tracker"
If Not files.FolderExists(data) Then files.CreateFolder(data)
q = Chr(34)
shell.Run "cmd /c " & q & q & here & "\runtime\node.exe" & q & " --disable-warning=ExperimentalWarning " & q & here & "\app\src\app\launch.ts" & q & " >> " & q & data & "\tracker.log" & q & " 2>&1" & q, 0, False
