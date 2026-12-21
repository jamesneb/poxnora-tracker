Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
pidFile = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Pox Nora Tracker\tracker.pid"
If files.FileExists(pidFile) Then
  pid = Trim(files.OpenTextFile(pidFile).ReadAll())
  shell.Run "taskkill /PID " & pid & " /T /F", 0, True
  files.DeleteFile pidFile
End If
