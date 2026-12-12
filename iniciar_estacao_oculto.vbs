' Liga SO a estacao do WhatsApp, sem janela (a ponte, a IA e o vigia rodam no S20).
' Para acompanhar: ver_log.bat. Para desligar tudo: parar.bat (a ponte) e fechar a estacao.
' Se ja houver estacao rodando (porta 3994), nao abre outra.
Option Explicit
Dim sh, fso, pasta, http, rodando
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
pasta = fso.GetParentFolderName(WScript.ScriptFullName)

rodando = False
On Error Resume Next
Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
http.setTimeouts 2000, 2000, 2000, 2000
http.open "GET", "http://127.0.0.1:3994/status", False
http.send
' sem token a estacao responde 401: isso ja prova que ela esta de pe
If Err.Number = 0 Then
  If http.status = 200 Or http.status = 401 Then rodando = True
End If
On Error GoTo 0

If rodando Then
  If WScript.Arguments.Count = 0 Then
    MsgBox "A estacao do WhatsApp ja esta rodando.", 64, "Ponte WhatsApp"
  End If
  WScript.Quit 0
End If

sh.CurrentDirectory = pasta
sh.Run "cmd /c """ & pasta & "\iniciar_estacao.bat""", 0, False
