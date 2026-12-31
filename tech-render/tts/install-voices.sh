#!/usr/bin/env bash
# Voice engines for tts.py, one place for every pin (publish-diagram, publish-shorts, tech-render).
#   gemini:<Name>  Gemini TTS over HTTPS (no package) + faster-whisper for word timings
#   kokoro:<voice> open-source fallback on the CPU (Apache 2.0)
#   edge-tts       last-resort fallback
# Pins: torch 2.7.1 sits between two breaking changes — newer torch dropped torch.jit.script
# (curated-transformers, via misaki, still calls it) and newer transformers needs torch >= 2.6.
set -euo pipefail
sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg espeak-ng
pip install -q edge-tts==7.4.2 faster-whisper==1.1.1   # whisper gets raw samples (gemini_tts.py), so any PyAV with a wheel works
pip install -q torch==2.7.1 --index-url https://download.pytorch.org/whl/cpu
pip install -q kokoro==0.9.4 transformers==4.53.3 soundfile
