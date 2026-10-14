# Lectern

Turns a university lecture recording you can already watch into a timestamped transcript, fully on your Mac.

Status: early prototype. The command line pipeline works; the desktop app in `app/` is being built.

## What works today

- `tools/with-cookies`: runs yt-dlp with your login for one lecture site, read from your browser by the public [lectern-cookie-reader](https://github.com/Lectern-HQ/lectern-cookie-reader) library (pinned to `v0.2.0`). macOS asks you first; the cookie file is deleted as soon as yt-dlp ends. Never prints or stores cookie values.
- `pipeline/lectern.py`: lecture link (or a local file) in, transcript out (`.txt`, `.srt`, `.vtt`, `.tsv`, `.json`). Downloads with yt-dlp, skips long silences such as the break, transcribes with mlx-whisper on the Mac GPU, then deletes the recording.

Nothing is uploaded anywhere.

## Setup (Apple Silicon Mac)

1. Install the tools:

   ```bash
   brew install yt-dlp ffmpeg python@3.12 rust
   ```

2. Create the Python environment (mlx does not support Python 3.14 yet):

   ```bash
   python3.12 -m venv .venv
   .venv/bin/pip install mlx-whisper
   ```

3. Build the cookie tool:

   ```bash
   cargo build --release --manifest-path tools/with-cookies/Cargo.toml
   ```

## Use

1. Open the lecture in your browser and make sure you are logged in.
2. Run:

   ```bash
   .venv/bin/python pipeline/lectern.py "https://mediaserver.unige.ch/play/311754" --language en
   ```

Languages: `en`, `fr`, `de`, `it`. Transcripts go to `~/Documents/Lectern Transcripts/` (change with `--out`).

Only use Lectern on recordings you are allowed to download, for your own study.

## Desktop app (in progress)

The app lives in `app/`: Tauri 2 with a **React and TypeScript** interface (Vite). The full stack is in [docs/decisions/0003-technology-stack.md](docs/decisions/0003-technology-stack.md); how the parts fit is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```bash
cd app
npm install
npm run tauri dev      # opens the app with live reload
npm run tauri build    # builds Lectern.app (and the DMG)
npm test               # interface tests (Vitest, React Testing Library)
npm run coverage       # tests with coverage (fails below 90% of lines)
```

Needs Node 20 or newer and Rust. The app name and bundle id are in `app/src-tauri/tauri.conf.json`.
