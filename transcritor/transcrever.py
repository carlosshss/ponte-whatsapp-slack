# Transcritor local (faster-whisper). Fica aberto e recebe pedidos pela
# entrada padrão, um JSON por linha: {"id": "...", "arquivo": "C:/.../audio.ogg"}
# e responde um JSON por linha: {"id": "...", "texto": "...", "duracao": 12.3}
# ou {"id": "...", "erro": "..."}. Usado pela ponte (transcricao.js).
import argparse
import json
import os
import sys
import time

sys.stdout.reconfigure(encoding="utf-8")
sys.stdin.reconfigure(encoding="utf-8")

ap = argparse.ArgumentParser()
ap.add_argument("--modelo", default="small")
ap.add_argument("--idioma", default="pt")
ap.add_argument("--threads", type=int, default=0)
ap.add_argument("--prompt", default="")
args = ap.parse_args()

PASTA_MODELOS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "modelos")


def responder(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


modelo = None


def carregar():
    global modelo
    if modelo is None:
        from faster_whisper import WhisperModel
        t0 = time.time()
        modelo = WhisperModel(args.modelo, device="cpu", compute_type="int8",
                              cpu_threads=args.threads or 0, download_root=PASTA_MODELOS)
        sys.stderr.write(f"modelo {args.modelo} carregado em {time.time() - t0:.1f}s\n")
        sys.stderr.flush()
    return modelo


responder({"pronto": True})
for linha in sys.stdin:
    linha = linha.strip().lstrip("﻿")
    if not linha:
        continue
    pid = None
    try:
        pedido = json.loads(linha)
        pid = pedido.get("id")
        t0 = time.time()
        segmentos, info = carregar().transcribe(
            pedido["arquivo"],
            language=args.idioma or None,
            beam_size=5,
            vad_filter=True,
            condition_on_previous_text=False,
            initial_prompt=args.prompt or None,
        )
        texto = " ".join(s.text.strip() for s in segmentos).strip()
        responder({"id": pid, "texto": texto, "duracao": round(info.duration, 1),
                   "segundos": round(time.time() - t0, 1)})
    except Exception as e:  # noqa: BLE001
        responder({"id": pid, "erro": f"{type(e).__name__}: {e}"})
