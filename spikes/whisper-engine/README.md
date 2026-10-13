# Whisper engine comparison

Tools used to compare mlx-whisper (the current pipeline) with whisper.cpp on one lecture.
Everything they download or write stays in `~/Library/Caches/Lectern/bench`, outside the repository.

## whisper.cpp

```bash
B=~/Library/Caches/Lectern/bench
git clone --depth 1 --branch v1.9.5 https://github.com/ggml-org/whisper.cpp $B/whisper.cpp
.venv/bin/python spikes/whisper-engine/run_whisper_cpp.py build $B/whisper.cpp
```

Models, checked against the SHA-256 that Hugging Face publishes:

| File | Source | SHA-256 |
| --- | --- | --- |
| `ggml-large-v3-turbo.bin` | `huggingface.co/ggerganov/whisper.cpp` | `1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69` |
| `ggml-silero-v5.1.2.bin` | `huggingface.co/ggml-org/whisper-vad` | `29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf` |

```bash
.venv/bin/python spikes/whisper-engine/run_whisper_cpp.py run \
  $B/whisper.cpp/build/bin/whisper-cli $B/ggml-large-v3-turbo.bin $B/ggml-silero-v5.1.2.bin \
  $B/audio.wav en $B/cpp/lecture
```

`audio.wav` is 16 kHz mono, made with the same ffmpeg command as the pipeline.

## Tests

```bash
.venv/bin/python -m unittest discover -s spikes/whisper-engine/tests
.venv/bin/python -m unittest discover -s tests
```

## Comparing the transcripts

```bash
.venv/bin/python spikes/whisper-engine/compare.py <mlx.json> <mlx seconds> <whisper.cpp.json> <whisper.cpp seconds> \
  --audio-seconds 6300 --break 2321 3370 --names "Mundell-Fleming,Eichengreen,Temin,Ruggie,Smoot-Hawley"
```
