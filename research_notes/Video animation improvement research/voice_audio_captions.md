# Voice, audio and captions for an automated YouTube explainer pipeline (free / open-source, CPU-only, as of Dec 2026)

Scope: narration TTS (English tech channel and Urdu history channel), word timing and forced alignment for karaoke captions, music and SFX sourcing, loudness and mixing, and caption best practice. Everything must run free on GitHub Actions (headless Linux, CPU only, about a 2 h job limit) and be licensed for monetized YouTube.

Repo context, checked locally on 2026-12-24: `.github/workflows/tech-render.yml`, `urdu-publish.yml` and `publish-diagram.yml` all run `pip install edge-tts` **unpinned**. `tech-render/tts/tts.py`, `urdu-render/tts.py` and `diagram-lab/video/tts/tts.py` call `edge_tts.Communicate(..., boundary='WordBoundary')` and synthesize beats one after another, because the code comments say parallel streams get throttled. No `loudnorm` or `sidechaincompress` use turned up in the repo's .py/.ts/.yml/.json files (searched with grep).

## (a) English narration TTS: options, licenses, CPU viability, word timestamps

### Takeaway
Kokoro-82M (Apache-2.0 weights, CPU-friendly, native English word timestamps) is the strongest free, commercially clean, offline replacement or fallback for edge-tts. Chatterbox (MIT) is the main expressive alternative, but it is retired and GPU-oriented. Many popular models are non-commercial (XTTS-v2, F5-TTS weights, IndexTTS, Fish Speech) and must be avoided. edge-tts itself has an unresolved licensing gray zone for monetized use, and it is fragile (Microsoft broke old clients in Oct 2026).

### Cited Findings
**Kokoro-82M**
- Latest version is v1.0 (27 Jan 2025); v0.19 came out 25 Dec 2024. No v1.1 appears on the model card. 82M params, built on StyleTTS 2 + ISTFTNet. v1.0 has **54 voices in 8 languages**. License **Apache-2.0**, and the card says it welcomes commercial deployment. Usage: the `kokoro` pip package (≥0.9.2) + `misaki` G2P + espeak-ng — [HF model card hexgrad/Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M)
- Training data was a few hundred hours from permissive, public-domain or synthetic sources, including CC BY sets (Koniwa, SIWIS). The card warns that sites with "kokoro" in their domain (kokorottsai.com, kokorotts.net) are unaffiliated and likely scams — [HF model card](https://huggingface.co/hexgrad/Kokoro-82M)
- CPU speed: informal reports only. About 6× real time on an Apple M3 Pro laptop with no GPU ([VisionStory review](https://www.visionstory.ai/open-source/kokoro-tts)); 3–5× real time on a "standard laptop" ([search-result summaries, e.g. texttolab](https://texttolab.com/blog/kokoro-tts-review)). OpenSpeech notes that speed depends on CPU and runtime, and that these estimates are not standardized benchmarks — [OpenSpeech](https://www.openspeech.dev/models/kokoro-82m)
- Word timestamps: a Replicate wrapper says Kokoro v1 gives word-level timestamps for **English voices only** — [Replicate siegerts/kokoro-tts-82m](https://replicate.com/siegerts/kokoro-tts-82m/readme). The tokens are misaki `MToken` objects with `start_ts`/`end_ts`. Kokoro-FastAPI added a guard because these can be `None` for some tokens — [Kokoro-FastAPI commit mirror](https://code.amethyst.name/public-mirrors/Kokoro-FastAPI/commit/88f19d775129747129911e35ad61efddee31cdd9); [pipeline.py copy](https://huggingface.co/spaces/kyboface/MyInfiniteTal/blob/main/kokoro/pipeline.py). The Rust port "Kokoros" writes a word/start/end TSV sidecar — [Kokoros](https://github.com/cybernagle/Kokoros)

**License roundup** (yaps.ai, licence checks read 10 Oct 2026; secondary source, but it reads the model cards) — [yaps.ai "Best Local TTS Models in 2026"](https://www.yaps.ai/blog/best-local-tts-models)
- **Chatterbox** (Turbo 350M / Multilingual 500M / Nano 110M): MIT code and weights, commercial use OK. Wants a GPU or Apple MPS; **Nano runs on CPU**.
- **Piper**: now GPL-3.0 (`piper1-gpl`); the archived original was MIT. Each voice has its own license, and the project says it is for "personal use and text to speech research only". Commercial status is **unclear**. Built for Raspberry Pi-class CPUs.
- **F5-TTS**: MIT code but **CC-BY-NC weights → no commercial use**.
- **Orpheus** 3B: Apache-2.0 on the card, but its Llama 3.2 base carries Meta's terms. Needs a GPU (a llama.cpp option exists).
- **Sesame CSM-1B**: Apache-2.0. CPU viability not stated.
- **Dia / Dia2** (1.6B; 1B/2B): Apache-2.0. GPU (~4.4 GB VRAM); CPU support listed as "to be added soon".
- **Zonos** v0.1: Apache-2.0, needs 6 GB+ VRAM.
- **MeloTTS**: MIT, designed for real-time CPU inference.
- **XTTS-v2**: **Coqui Public Model License, non-commercial**.
- **Kyutai Pocket TTS** (100M): CC BY 4.0 with prohibited-use terms; commercial use OK with attribution. About 6× real time on 2 cores of a MacBook Air M4. No pause or silence insertion.
- **IndexTTS-2.5**: bilibili license, so treat it as non-commercial unless agreed. **Fish Audio S2 Pro**: research license, so a separate license is needed. **KittenTTS** 15–80M runs on CPU (license not stated); KittenTTS 2 (1.7B) uses the Stellon Labs Community License.
- The yaps article gives no word-timestamp support for any model.
- XTTS-v2: Coqui shut down in Jan 2024, so a commercial license can no longer be bought. The CPML restriction is reported to cover outputs too — [localaimaster XTTS license](https://localaimaster.com/blog/xtts-coqui-commercial-license); [dev.to](https://dev.to/getpocketcore/the-most-popular-open-source-voice-cloning-model-cant-be-used-commercially-25a8)
- Chatterbox: "As of August 2026, Chatterbox is retired research and is no longer maintained", per search-result summaries of 2026 comparison posts — [localaimaster Kokoro vs XTTS vs Chatterbox](https://localaimaster.com/blog/kokoro-vs-xtts-vs-chatterbox); [dograh](https://www.dograh.com/hub/blogs/kokoro-vs-chatterbox-vs-xtts) (**not verified against Resemble's own repo**)

**edge-tts (current pipeline)**
- **Licensing:** a Microsoft Q&A question posted 2026-12-14 asked exactly this (edge-tts narration for monetized YouTube). The only answer is labeled "AI answer / AI-generated content may be incorrect", not from Microsoft staff. It says: "Microsoft has not published an Edge Read Aloud or `edge-tts` license that expressly authorizes automated generation of narration for monetized videos, so this usage should not be treated as commercially cleared; use Azure AI Speech or obtain written authorization from Microsoft". It also says the edge-tts open-source license covers code only, not the voices or output — [Microsoft Q&A 6102333](https://learn.microsoft.com/en-us/answers/questions/6102333/is-microsoft-edge-tts-permitted-for-commercial-use?page=1#answer-13093088); a similar thread: [Q&A 6091421](https://learn.microsoft.com/en-us/answers/questions/6091421/subject-commercial-usage-rights-for-edge-tts-neura)
- **Reliability:** around **2026-10-13** Microsoft started rejecting the v1 `Sec-MS-GEC` token, and every synthesis returned HTTP 403. **edge-tts 7.3.0 added v2 token support** (PR #492); 7.3.1 was reported working. Projects pinned to 7.2.7 broke — [hermes-agent #140990](https://github.com/NousResearch/hermes-agent/issues/140990); [hermes-agent #137944](https://github.com/NousResearch/hermes-agent/issues/137944); [rany2/edge-tts PR #492](https://github.com/rany2/edge-tts/pull/492). Some JS ports (edge-tts-universal 1.4.0) still sent v1 tokens. One report says Microsoft also 403s any handshake whose User-Agent is not Edge ≥137 — [pavilio PR #154](https://github.com/gmotyl/pavilio/pull/154). A maintainer suggests checking clock skew if 403s persist after upgrading — [rany2 discussion #422](https://github.com/rany2/edge-tts/discussions/422)
- **YouTube side:** the July 2025 monetization update targets mass-produced, repetitive or inauthentic content, not synthetic voices as such (secondary commentary) — [Hans India](https://www.thehansindia.com/tech/youtube-monetisation-rules-change-no-more-ai-or-repetitive-content-from-july-15-986594); [dev.to monetization-safe TTS](https://dev.to/jadenvo259/monetization-safe-text-to-speech-for-youtube-licences-youtubes-ai-rules-and-a-workflow-that-4n9)

**Azure (the paid path, with a free tier)**
- Azure Speech **F0 free tier: 500,000 neural TTS characters/month**, which secondary sources say does not expire. F0 is throttled at about 20 requests/min. When the allowance runs out, requests are rejected rather than billed. HD, custom and personal voices are reportedly excluded. Standard neural pay-as-you-go is about $15–16 per 1M chars — [Microsoft Q&A on F0 commercial use](https://learn.microsoft.com/en-us/answers/questions/6085784/commercial-use-of-azure-ai-speech-free-tier-f0-neu); [cartesia](https://www.cartesia.ai/learn/top-microsoft-azure-text-to-speech-alternatives); [texttolab](https://texttolab.com/blog/azure-text-to-speech-pricing) (**not checked against Microsoft's own pricing page**)
- According to the AI answer on Q&A, Azure's TTS transparency note lists media, marketing and educational uses, subject to the subscription terms, the Acceptable Use Policy and the Speech code of conduct — [Microsoft Q&A 6102333](https://learn.microsoft.com/en-us/answers/questions/6102333/is-microsoft-edge-tts-permitted-for-commercial-use?page=1#answer-13093088) (**paraphrase; exact clause not verified**)

**Google Cloud TTS**
- Chirp 3: HD has a free allowance of **1M characters/month**, then $30/1M. Billing must be enabled, and overage is charged automatically — [Google Cloud TTS pricing](https://cloud.google.com/text-to-speech/pricing); [Chirp 3 HD docs](https://docs.cloud.google.com/text-to-speech/docs/chirp3-hd)

### Inferences
- About 1,200 words is roughly 7,000–8,000 characters. A month of daily English videos (~240k chars) fits inside Azure F0's 500k/month, and English plus Urdu at ~2 videos/day would be near the cap. Google Chirp 3 HD's 1M/month would also cover it. The cost is a key plus billing setup, and on Google a credit card that can be charged.
- At a conservative 3× real time, Kokoro on a GitHub Actions 2–4 vCPU runner should render 7–9 min of audio in about 3–5 min (extrapolated, **not benchmarked on Actions**). It removes the network dependency and the edge-tts licensing gray zone, and it gives English word timestamps directly, so karaoke captions keep working.
- Because the repo's workflows install edge-tts unpinned, they already pick up the 7.3.x Sec-MS-GEC fix. But Microsoft can break the endpoint again at any time. A fallback chain is the robust design: edge-tts → Kokoro (English), or edge-tts → Azure F0 once a key exists.
- Expressive LLM-style TTS models (Orpheus, Dia, Zonos, CSM, Chatterbox full) are GPU-bound. They are impractical in a 2-hour CPU job for 7–9 min of audio.
- Suggested quality/practicality order for this pipeline (judgment, not leaderboard data): Azure Neural or Google Chirp HD (licensed, best) ≈ edge-tts voices (same Microsoft voices, unclear license) > Kokoro (CPU, Apache) > MeloTTS / Kyutai Pocket / Chatterbox Nano > Piper.

### Gaps
- No TTS Arena or leaderboard rankings with dates were retrieved. The Kokoro card mentions TTS Spaces Arena but gives no rank.
- StyleTTS2, Parler-TTS (English) and the free tiers of OpenAI/ElevenLabs were not checked against primary sources.
- Chatterbox's retirement and Kyutai Pocket TTS terms come from secondary posts only.
- No measured CPU real-time factor on GitHub Actions runners for any model.
- Whether edge-tts or Azure SSML emphasis and `<break>` tags work through the edge-tts endpoint was not verified (edge-tts is known to restrict custom SSML; **unverified here**).

## (b) Urdu narration TTS

### Takeaway
A December 2026 peer-review-track evaluation ranks **edge-tts ur-PK-AsadNeural** and **Google Gemini TTS** clearly best for Urdu, ahead of the open models. Both open-weight options are weaker: MMS-TTS is also **CC-BY-NC, so it cannot be used for monetized videos**, and Indic Parler-TTS (Apache-2.0) adds hallucinated speech. No open, commercially licensed Urdu TTS matches the Microsoft and Google voices. The clean upgrade is Azure Neural (ur-PK) via a key, or Google Chirp 3 HD ur-IN.

### Cited Findings
- **arXiv 2608.02235v2** "Domain-Specific Evaluation of Urdu Text-to-Speech Systems across Four Speech Domains" (Jafar, Sarmad, Yousaf, Bashir, FAST-NUCES Lahore; arXiv stamp 08 Dec 2026; under review at ACM TALLIP). Systems: MMS-TTS urd-script_arabic (CC-BY-NC 4.0, VITS, 16 kHz), Indic Parler-TTS (Apache-2.0, 44.1 kHz), Microsoft Edge TTS ur-PK-AsadNeural (via the edge-tts client, MP3), Google Gemini TTS (gemini-2.5-flash-preview-tts, voice Charon; Urdu not a documented TTS language) — [arXiv HTML](https://arxiv.org/html/2608.02235)
  - CER (whisper-large-v3): **Edge 0.041**, Gemini 0.047, MMS 0.097, Indic Parler 0.139, natural recordings 0.077. WER: Edge 0.116, Gemini 0.129, MMS 0.225, Indic Parler 0.230.
  - UTMOS: Gemini 3.91, Edge 3.86, Indic Parler 3.80, MMS 3.20. UTMOS is English-trained and not validated for Urdu.
  - Listener ratings: Edge and Gemini beat MMS and Indic Parler **in every domain**. All four systems scored lowest in the "Emotional" domain.
  - Indic Parler-TTS errors were mostly **extra speech beyond the input text**, more often when the input ended in punctuation.
  - Diacritics were stripped before scoring, so the paper **does not assess diacritic pronunciation** (e.g. اِنکا).
  - Azure, IndicF5 and XTTS were not evaluated.
- MMS-TTS Urdu checkpoints (Arabic, Devanagari and Latin scripts) are all **CC-BY-NC 4.0** — [HF facebook/mms-tts-urd-script_arabic](https://huggingface.co/facebook/mms-tts-urd-script_arabic); [devanagari](https://huggingface.co/facebook/mms-tts-urd-script_devanagari). ONNX repackages (Phoonnx) inherit the NC license — [Phoonnx/vits-ur-mms-graphemes](https://huggingface.co/Phoonnx/vits-ur-mms-graphemes)
- Google Chirp 3: HD lists **Urdu (India) ur-IN** among its languages, inside the 1M-chars/month free tier — [Chirp 3 HD docs](https://docs.cloud.google.com/text-to-speech/docs/chirp3-hd); [pricing](https://cloud.google.com/text-to-speech/pricing)
- An unreviewed GitHub benchmark marks MMS-TTS Urdu "REJECTED" — [zifshaka-source/tts_models_evaluation](https://github.com/zifshaka-source/tts_models_evaluation) (low weight)

### Inferences
- For the Urdu channel, the current edge-tts ur-PK voice is already the measured quality leader among accessible options. The issue is licensing and endpoint fragility, not quality. The licensed equivalent of the same voice family is Azure Neural ur-PK on the F0 key. Google Chirp 3 HD ur-IN is an alternative, but its Indian-Urdu accent may suit a Pakistani audience less (**judgment**).
- Do not ship MMS-TTS on a monetized channel. Indic Parler-TTS is license-clean, but it needs a guard against hallucinated tails, e.g. strip final punctuation and/or check duration and ASR afterwards.
- For diacritic problems like اِنکا, the practical lever with Microsoft voices is text pre-processing (respelling, adding or removing zer/zabar), or SSML `<phoneme>`/`<sub>` on Azure. **Unverified** whether Azure Urdu supports phoneme tags.

### Gaps
- No primary source found on Azure ur-PK voice availability under F0, on ur-IN Microsoft voices, or on IndicF5 / AI4Bharat Urdu support and license.
- No study of Urdu diacritic handling by any TTS system.
- Gemini TTS Urdu is a preview and Urdu is not a documented language. Its free-tier terms and commercial-output terms were not checked.

## (c) Word timestamps and forced alignment for karaoke captions

### Takeaway
Keep native TTS word boundaries as the primary source: edge-tts/Azure WordBoundary, or Kokoro `start_ts`/`end_ts` for English. Use forced alignment only as a fallback or for re-timing. Among aligners, CTC/wav2vec2 forced alignment (WhisperX, ctc-forced-aligner) is the accuracy reference, with roughly sub-100 ms error. whisper.cpp word timestamps are experimental and coarse. For Urdu, MMS-based CTC alignment (mms-1b-all, urd) is the practical path, because WhisperX has no stock Urdu align model.

### Cited Findings
- whisper.cpp token timing is reported off by about one token, aligned to word ends rather than starts. A proposed fix lifts F1@50 ms on TIMIT from 41 to 81, on par with WhisperX, but this is a proposal, not a shipped feature — [openscreen issue #948](https://github.com/getopenscreen/openscreen/issues/948). whisper.cpp's own feature list marks word timestamps as experimental — [awesomeosai roundup](https://awesomeosai.com/self-hosted/speech-to-text)
- WhisperX (wav2vec2 forced alignment) is described as sub-100 ms; one comparison reports a 0.047 s median error. It runs on CPU but much more slowly than on GPU — [whipscribe word-timestamps comparison](https://whipscribe.com/blog/word-level-timestamps-whisper-2026); [aifoss 2026 shootout](https://aifoss.dev/blog/faster-whisper-vs-whispercpp-vs-whisperx-2026); a 2026 academic study of word-boundary accuracy: [arXiv 2610.17782](https://arxiv.org/html/2610.17782v1) (not read in full)
- WhisperX approach: VAD → 30 s chunks → forced phoneme alignment with an external character-based wav2vec2 model — [arXiv 2409.11252 "WER We Stand: Benchmarking Urdu ASR"](https://arxiv.org/html/2409.11252v3)
- A 2026 multilingual corpus paper used **facebook/mms-1b-all (urd)** as the alignment ASR for its Urdu configuration — [WorldSpeech arXiv 2605.09167](https://arxiv.org/pdf/2605.09167)
- Community Urdu wav2vec2 fine-tunes are weak (e.g. WER 0.57 on Common Voice) — [kingabzpro/wav2vec2-60-Urdu-V8](https://huggingface.co/kingabzpro/wav2vec2-60-Urdu-V8)
- Kokoro native word timestamps: English only (see section a) — [Replicate readme](https://replicate.com/siegerts/kokoro-tts-82m/readme)

### Inferences
- With known script text, forced alignment (not transcription) is the right tool: feed the exact narration text plus the audio to a CTC aligner. This avoids ASR errors in captions. Native TTS boundaries are better still, since they have zero alignment error and need no extra model.
- A repo-specific fallback: if a different TTS engine is adopted for Urdu that lacks word boundaries, align with MMS-based CTC (ctc-forced-aligner or torchaudio MMS_FA) on CPU. A 7–9 min file should be feasible in minutes (**not benchmarked**).
- `@remotion/install-whisper-cpp` gives convenient Node integration, but its word timings would need correcting (e.g. shift starts), so it is not ideal for karaoke precision.

### Gaps
- No primary CPU timing benchmarks for WhisperX, ctc-forced-aligner, stable-ts, MFA or aeneas on GitHub Actions hardware.
- The ctc-forced-aligner README was not fetched, so its Urdu romanization (uroman) handling is unverified.
- Montreal Forced Aligner Urdu acoustic models and aeneas Urdu support were not checked.

## (d) Music and SFX sourcing; AI music generation licenses

### Takeaway
The YouTube Audio Library is the only source that is officially **exempt from Content ID claims**. Pixabay is free to use but some tracks are registered in Content ID (marked with a shield icon), so filter them out. For SFX, the Sonniss GDC bundles explicitly allow monetized YouTube use (no AI training). For AI music, **MusicGen weights are CC-BY-NC (non-commercial)**. ACE-Step (Apache-2.0 v1 / MIT v1.5) is the clean option, and Stable Audio Open uses a revenue-capped community license.

### Cited Findings
- YouTube Audio Library: music can be monetized. Tracks downloaded from the library "won't be claimed by a rights holder through the Content ID system". CC-licensed tracks still need attribution in the description, and there is an "Attribution not required" filter — [YouTube Help 3376882](https://support.google.com/youtube/answer/3376882); [YouTube monetization guidance](https://support.google.com/youtube/answer/2490020?hl=en); Creator Music free licenses: [YouTube Help 11611019](https://support.google.com/youtube/answer/11611019)
- Pixabay Music: the license is free, but some contributors or distributors register tracks in Content ID, and those tracks show a **shield icon**. Disputes use Pixabay's license certificate, and Pixabay warns that a rejected appeal can escalate. Creator-tracked claims on Pixabay tracks continued in 2025 — [mubert Pixabay licence & Content ID](https://mubert.com/blog/pixabay-music-licence-content-id-claims); [streamermusic](https://streamermusic.com/stream-safe-music/pixabay-music/); [soundclaimcheck](https://soundclaimcheck.com/recent/) (secondary; Pixabay FAQ not fetched)
- Sonniss #GameAudioGDC bundles: usable in "YouTube videos you monetize"; AI/ML training on the sounds is prohibited; no redistribution as a sound library — [Sonniss GameAudioGDC](https://sonniss.com/gameaudiogdc/); license page to verify: https://sonniss.com/gdc-bundle-license/
- An existing open-source motion-graphics SFX skill keeps a LICENSES.md for CC0/free SFX sources — [Barty-Bart/motion-graphics LICENSES.md](https://github.com/Barty-Bart/motion-graphics/blob/main/skills/sound-effects/LICENSES.md) (not opened)
- AI music: **MusicGen/AudioCraft** code is MIT but the **weights are CC BY-NC 4.0 → no commercial use**. **ACE-Step** v1 is Apache-2.0 (code and weights); v1.5 is MIT, and generated music is usable commercially. **Stable Audio Open** uses the Stability AI Community License, free commercially only under **US$1M annual revenue** (registration reportedly required) — [boppy license explainer](https://boppy.me/blog/open-source-ai-music-model-licenses); [it-jim](https://www.it-jim.com/blog/best-open-source-ai-music-generator/); [themusic.tech AudioCraft review](https://themusic.tech/company/audiocraft) (secondary; model cards not fetched)

### Inferences
- The safest automated music pipeline is a curated, committed set of YouTube Audio Library tracks, filtered by "Attribution not required" or with auto-generated credits in the description. Pixabay can be a second source if shield-marked tracks are excluded and each track's license certificate is stored for disputes.
- ACE-Step can generate unique beds, so no Content ID collisions are possible. But it is GPU-oriented (**unverified on CPU**), so generate offline once and commit a library rather than generate per video in Actions.
- SFX (pops, whooshes, ticks, chimes) should come from CC0 sources (Kenney, freesound CC0-filtered) or Sonniss, with a license ledger file per asset.

### Gaps
- Not verified from primary pages: Free Music Archive, Incompetech/Kevin MacLeod (CC-BY 4.0; reported Content ID behavior), Uppbeat free-tier terms, freesound per-sound license mix, Kenney audio CC0 (widely known as CC0 but not fetched here), YuE license.
- Stable Audio Open and ACE-Step license text was not read from the official model cards.

## (e) Mixing and mastering (loudness, ducking, making TTS less robotic)

### Takeaway
Master to about **-14 LUFS integrated, -1 dBTP**, using **two-pass** ffmpeg loudnorm, which is about 2× more accurate than single-pass. Duck music under the voice with `asplit` → `sidechaincompress` (voice as key) → `amix`. -14 LUFS is a widely used convention, not a published YouTube spec.

### Cited Findings
- -14 LUFS is a convention (what YouTube playback normalization converges to) and is not a published YouTube rule. It is commonly paired with a -1 dBTP ceiling — [Wada Digital Lab](https://en.wadadigitallab.com/blog/youtube-loudness-kakunin); [sppeedy](https://sppeedy.com/blogs/lufs-for-youtube)
- In a test on raw voice at -14 LUFS, two-pass loudnorm averaged a 1.16 LU target error versus 2.02 LU for single-pass. Single-pass is a "live estimator" — [dev.to loudnorm tested](https://dev.to/jadenvo259/ffmpeg-loudnorm-tested-single-pass-vs-two-pass-vs-dynaudnorm-14-16-lufs-1o3d); [32blog loudnorm guide](https://32blog.com/en/ffmpeg/ffmpeg-audio-normalization-loudnorm)
- Two-pass recipe:
  - Pass 1 measures: `ffmpeg -i in -af loudnorm=I=-14:TP=-1:LRA=11:print_format=json -f null -`
  - Pass 2 feeds `measured_I`, `measured_TP`, `measured_LRA`, `measured_thresh` (and offset) back in with `linear=true`, and adds `-ar 48000`, because loudnorm upsamples internally — [ffmpeg-micro loudnorm guide](https://www.ffmpeg-micro.com/blog/ffmpeg-loudnorm-filter-ebu-r128); [32blog](https://32blog.com/en/ffmpeg/ffmpeg-audio-normalization-loudnorm)
- Ducking: ffmpeg's `sidechaincompress` takes two inputs (main, then sidechain). Use `asplit` on the voice so one copy keys the compressor, then `amix` the ducked music with the other voice copy — [FFmpeg-user 2018 thread](https://ffmpeg.org/pipermail/ffmpeg-user/2018-August/040933.html); [FFmpeg-user Nov 2024](https://ffmpeg.org/pipermail/ffmpeg-user/2024-November/058870.html)
- Cookbook presets (FFmpeg 6.1), unverified against the docs: natural duck `threshold=0.02:ratio=6:attack=300:release=1500`; tight duck `ratio=8:attack=50:release=500` — [ffmpeg-cookbook audio-ducking](https://ffmpeg-cookbook.pages.dev/en/articles/audio-ducking/). Official reference: https://ffmpeg.org/ffmpeg-filters.html#sidechaincompress

### Inferences
- Example graph (adapt the levels):
  `[1:a]asplit=2[vkey][vmix];[0:a]volume=0.25[m];[m][vkey]sidechaincompress=threshold=0.02:ratio=6:attack=150:release=900[duck];[duck][vmix][2:a]amix=inputs=3:normalize=0[pre]`, then two-pass loudnorm on `[pre]`. Here 0 = music, 1 = voice, 2 = SFX bus.
  - `normalize=0` stops amix from silently halving the levels.
- Because Remotion mixes audio itself, there are two options: (1) pre-mix voice, music and SFX with ffmpeg and give Remotion a single track, or (2) let Remotion render, then run a loudnorm two-pass on the final MP4 audio (`-c:v copy`). Option 2 is the minimal change.
- TTS "warmth" tricks, all ffmpeg built-ins, so CPU-cheap:
  - a gentle high-pass (~80 Hz)
  - a small low-shelf boost around 150–250 Hz
  - de-ess with `deesser`, or a dynamic EQ around 5–8 kHz
  - a very low room-tone or noise bed under the voice, so silences are not digitally dead
  - 250–400 ms gaps between sentences and longer gaps at scene changes
  (Engineering judgment, **not sourced** above.)

### Gaps
- The official ffmpeg filter docs were not fetched, so parameter ranges and defaults for sidechaincompress and deesser are not quoted.
- No sourced evidence on which EQ or room-tone treatments improve listener perception of TTS.
- SSML emphasis or prosody via edge-tts is not verified (see a).

## (f) Captions: on-screen karaoke best practice and uploaded caption tracks

### Takeaway
There is no official YouTube guidance on word-highlight styling. Common practice: 32–42 characters per line, at most 2 lines, about 5–8 words per line for long-form, under about 17 characters/second. Retention-lift claims for word-by-word captions are anecdotal. Uploading an accurate SRT/VTT track is cheap (the pipeline already has exact text and timings) and helps accessibility. Its SEO effect is plausible but unverified.

### Cited Findings
- Line length guidance conflicts: about 32–42 chars/line with a 2-line max is most common. Words per line: 7–8 for long-form and 4–5 for Shorts (one source), or 5–7 (another). Reading speed under about 17 chars/sec — [caption-x guide](https://caption-x.com/blog/how-to-add-captions-youtube); [editbuddy](https://editbuddy.app/blog/complete-guide-auto-captions-youtube); [markstudios burned-in vs closed](https://www.markstudios.com/blog/video-captions-2026-burned-in-vs-closed-captions) (vendor blogs)
- Retention claims for word-highlighted captions (20–35% higher; one case study 38% → 54%) are anecdotal creator and vendor reports — [captions.ai](https://captions.ai/blog/how-to-add-auto-captions-to-videos-tips-tools); [transcribenext](https://transcribenext.com/blog/youtube-captions-algorithm-boost-314-percent) (low reliability)
- Several blogs say YouTube indexes caption text. Others say auto-captions count for accessibility but not SEO. Auto-caption accuracy estimates range from 68–93%. **None of this is official** — [verbalscripts](https://www.verbalscripts.com/solutions/how-to-edit-auto-generated-youtube-captions); [voqusa](https://www.voqusa.com/en/blog/auto-captions-generator-2026)

### Inferences
- Since the script and the TTS word timings are known exactly, the pipeline can emit a perfect SRT/VTT for free and upload it via the YouTube Data API `captions.insert`. This matters most for Urdu, where YouTube auto-captions are likely weaker. At minimum this is an accessibility win.
- For burned-in karaoke at 1080p: keep 1–2 short lines in the lower third, above YouTube's progress-bar/UI zone, and highlight the active word rather than showing whole sentences (consistent with the line-length guidance above; specific pixel sizes **unsourced**).

### Gaps
- No official YouTube Help statement on whether uploaded captions affect search ranking.
- Exact Data API quota cost for `captions.insert` not checked.
- No rigorous study of the retention effect of word-by-word captions on long-form explainers.
