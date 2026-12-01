#!/usr/bin/env sh
set -eu
cd -- "$(dirname -- "$0")"
if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' 'O acesso local precisa do Node.js 22 ou mais recente.'
  exit 1
fi
if ! command -v ffmpeg >/dev/null 2>&1 && [ -z "${FFMPEG_PATH:-}" ]; then
  printf '%s\n' 'Para reproduzir formatos que precisam de conversão, instale o FFmpeg com sudo apt install ffmpeg.'
fi
exec node ./dev.mjs --host 127.0.0.1 --port 4177 --open
