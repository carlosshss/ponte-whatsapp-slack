Option Explicit

Dim shell, fs, pasta, node, aspas
Set shell = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
pasta = fs.GetParentFolderName(WScript.ScriptFullName)
node = "node.exe"
If WScript.Arguments.Count > 0 Then node = WScript.Arguments(0)
aspas = Chr(34)
shell.CurrentDirectory = pasta
WScript.Quit shell.Run(aspas & node & aspas & " " & aspas & fs.BuildPath(pasta, "publicador-chat.js") & aspas, 0, True)
