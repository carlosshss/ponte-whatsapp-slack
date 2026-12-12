' Liga a ponte sem janela (o iniciar.bat roda escondido e religa sozinho se cair).
' Para acompanhar: ver_log.bat. Para desligar: parar.bat.
Option Explicit
Dim sh, fso, pasta, http, rodando
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
pasta = fso.GetParentFolderName(WScript.ScriptFullName)

' Já está rodando? (duas pontes ao mesmo tempo brigam pela sessão do WhatsApp)
rodando = False
On Error Resume Next
Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
http.setTimeouts 2000, 2000, 2000, 2000
http.open "GET", "http://127.0.0.1:3999/status", False
http.send
If Err.Number = 0 Then
  If http.status = 200 Then rodando = True
End If
On Error GoTo 0

If rodando Then
  If WScript.Arguments.Count = 0 Then
    MsgBox "A ponte WhatsApp já está rodando (escondida)." & vbCrLf & vbCrLf & _
      "Para ver o que ela está fazendo: ver_log.bat" & vbCrLf & "Para desligar: parar.bat", 64, "Ponte WhatsApp"
  End If
  WScript.Quit 0
End If

sh.CurrentDirectory = pasta
sh.Environment("PROCESS")("PONTE_OCULTA") = "1"
sh.Run "cmd /c """ & pasta & "\iniciar.bat""", 0, False
