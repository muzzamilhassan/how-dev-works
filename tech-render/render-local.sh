#!/usr/bin/env bash
# Render one episode on this laptop (no GitHub): voice + timeline + video + audio mix.
#   bash tech-render/render-local.sh tech-render/specs/<id>.json [voice]
# voice defaults to the spec's (gemini:Charon); pass e.g. en-US-BrianNeural to skip Gemini.
# Needs: GEMINI_API_KEY (in the repo's .env, or your environment) for the Gemini voice, and the voice tools in
# %LOCALAPPDATA%\how-dev-works\py312 (Python 3.12 + faster-whisper + edge-tts).
# SKIP_TTS=1 re-renders with the voice clips already in public/tts (no voice requests).
# Output: tech-render/out/<id>.mp4
set -euo pipefail
SPEC="$(cd "$(dirname "$1")" && pwd -W 2>/dev/null || pwd)/$(basename "$1")"
cd "$(dirname "$0")"
PY="${LOCALAPPDATA:-$HOME/AppData/Local}/how-dev-works/py312/Scripts"
FF="$(ls -d "${LOCALAPPDATA:-$HOME/AppData/Local}"/Microsoft/WinGet/Packages/Gyan.FFmpeg*/ffmpeg-*/bin 2>/dev/null | head -1 || true)"
export PATH="$PY:${FF:+$FF:}$PATH"
# the repo's .env (git-ignored) holds GEMINI_API_KEY=...
if [ -z "${GEMINI_API_KEY:-}" ] && [ -f ../.env ]; then
  GEMINI_API_KEY="$(grep -E '^GEMINI_API_KEY=' ../.env | head -1 | cut -d= -f2- | tr -d '\r"'"'"' ')"
  export GEMINI_API_KEY
fi
# or a key saved with [Environment]::SetEnvironmentVariable(..., 'User') in a shell opened earlier
if [ -z "${GEMINI_API_KEY:-}" ] && command -v powershell >/dev/null; then
  GEMINI_API_KEY="$(powershell -NoProfile -c "[Environment]::GetEnvironmentVariable('GEMINI_API_KEY','User')" | tr -d '\r')"
  export GEMINI_API_KEY
fi
if [ -n "${2:-}" ]; then
  mkdir -p out/local-specs
  TMP="out/local-specs/$(basename "$SPEC")"
  node -e "const f=require('fs');const s=JSON.parse(f.readFileSync(process.argv[1]));s.voice=process.argv[3];f.writeFileSync(process.argv[2],JSON.stringify(s,null,2))" "$SPEC" "$TMP" "$2"
  SPEC="$TMP"
fi
echo "[local] python: $(command -v python) · gemini key: $([ -n "${GEMINI_API_KEY:-}" ] && echo set || echo missing)"
CONCURRENCY="${CONCURRENCY:-6}" node make.mjs "$SPEC" ${RENDER_FLAG---render}
