import sys, av
# converte WAV em OGG/Opus mono (formato de mensagem de voz do WhatsApp)
entrada, saida = sys.argv[1], sys.argv[2]
i = av.open(entrada)
o = av.open(saida, 'w', format='ogg')
s = o.add_stream('libopus', rate=48000)
s.layout = 'mono'
r = av.AudioResampler(format='flt', layout='mono', rate=48000)
for f in i.decode(audio=0):
    for g in r.resample(f):
        for p in s.encode(g): o.mux(p)
for p in s.encode(None): o.mux(p)
o.close(); i.close()
