# Which edge-tts voices work from THIS machine? (cloud runners get throttled per voice)
#   python tts/voice-probe.py en-US-AndrewNeural,en-US-GuyNeural [sentences]
# One attempt per sentence, 2 s pause after a failure; prints a table: voice, ok, failed, seconds.
import asyncio, sys, time
import edge_tts

SENTENCES = [
    "Your app sends every query to one database.",
    "Then traffic grows, and you get a thousand reads every second.",
    "Most of those queries only read data and never change anything.",
    "But they still wait in line behind every write.",
    "So you keep copies of the database on other machines.",
    "The primary sends every change to its replicas.",
    "Now every write still goes to the primary.",
    "And the reads are spread across the replicas instead.",
    "There is one catch: a replica can be a few milliseconds behind.",
    "One place to write, many places to read.",
]

async def say(voice, text):
    n = 0
    async for ch in edge_tts.Communicate(text, voice, rate='+0%', boundary='WordBoundary').stream():
        if ch['type'] == 'audio':
            n += len(ch['data'])
    if n < 5000:
        raise RuntimeError('silent')

async def main():
    voices = [v.strip() for v in sys.argv[1].split(',') if v.strip()]
    count = int(sys.argv[2]) if len(sys.argv) > 2 else len(SENTENCES)
    print('%-34s %4s %6s %6s' % ('voice', 'ok', 'failed', 'secs'), flush=True)
    for v in voices:
        ok = bad = 0
        t0 = time.time()
        for s in SENTENCES[:count]:
            try:
                await say(v, s)
                ok += 1
            except Exception:
                bad += 1
                await asyncio.sleep(2)
            await asyncio.sleep(0.4)
        print('%-34s %4d %6d %6.0f' % (v, ok, bad, time.time() - t0), flush=True)

asyncio.run(main())
