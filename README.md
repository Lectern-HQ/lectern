# Lectern

A desktop app that turns a university lecture recording you can already watch into a timestamped transcript, entirely on your computer.

Paste the lecture's link. You log in to the lecture site once in a window inside Lectern, which then downloads the recording, transcribes it with Whisper, skips the break, and saves `.txt`, `.srt`, `.vtt` and `.json` files to `~/Documents/Lectern Transcripts` (or the folder chosen in Settings). Where that window does not work, a setting has Lectern use your browser's login instead.

Only use Lectern on recordings you are allowed to download, for your own study. Before every download Lectern asks whether the teacher allows downloads, and downloads nothing if not ([decision 10](docs/decisions/0010-teacher-download-permission.md)).

Status: released for Mac and Windows. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## What stays on your computer

Everything about your lectures: the login, the recording, the audio and the transcript. There are no accounts, and nothing about your lectures is sent to us. The login you make inside Lectern is kept until you sign out. Lectern gives the download only the cookies for the lecture's site, in a private file deleted right after it, and empties its work folder after each job. The network is used for the download itself (with your own session), for the speech models on the first run (their checksums are verified), to check for updates, and for your licence key. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#what-stays-on-the-computer-and-what-is-sent).

## Supported computers

- macOS 13 Ventura or later, on Apple Silicon or Intel (much slower to transcribe on Intel). One app serves both.
- Windows 10 or 11, 64-bit (x64), on a processor with AVX2. Lectern says so when it opens if yours is too old.
- No Windows on ARM ([decision 9](docs/decisions/0009-supported-computers.md)).

Lectern works with any lecture platform whose player yt-dlp can read with your login. It has been tested on the University of Geneva's media server.

## Installing on a Mac

1. Open `Lectern_mac_universal.dmg` from the release and drag Lectern to Applications.
2. Open Lectern.
3. The first time you transcribe, log in to your lecture site in the window Lectern opens.

A DMG built on your own Mac with `npm run dmg` is not notarized, so macOS refuses it the first time: open System Settings > Privacy & Security and choose Open Anyway, then open Lectern again.

## Installing on Windows

1. Open `Lectern_windows_setup.exe` from the release.
2. The installer is not signed yet, so Windows shows a blue window: choose More info, then Run anyway. It needs no administrator password.
3. Open Lectern. The first time you transcribe, log in to your lecture site in the window Lectern opens.

The installer can also be built by hand, see [docs/RELEASING.md](docs/RELEASING.md#windows-build).

## For developers

The app lives in `app/`: Tauri 2, with the interface in React and TypeScript (`app/src`) and every tool run from Rust (`app/src-tauri`). The window only draws what Rust sends ([decision 2](docs/decisions/0002-tools-run-from-rust.md)). Browser cookies are read by [lectern-cookie-reader](https://github.com/Lectern-HQ/lectern-cookie-reader), an open source Rust library pinned in `app/src-tauri/Cargo.toml`.

### Needs

- Node 24.15 or newer, Rust (stable), and Xcode's command line tools.
- To run the app from source: `yt-dlp`, `ffmpeg` and `whisper-cli` (whisper.cpp) on your `PATH`. Development builds look there; release builds use only the copies bundled with the app.
- To build a DMG: `gnupg`, `cmake` and `nasm`, for building the bundled tools.

### Run and test

```sh
cd app
npm install
npm run tauri dev      # opens the app with live reload
npm test               # interface tests (Vitest, React Testing Library)
npm run coverage       # the same with line coverage (fails below 90%)
npm run e2e            # end-to-end tests in headless Chromium, Rust faked (docs/TESTING.md)
npm run check          # type check
npm run build          # type check and build the interface
npm run dmg            # build the bundled tools, then the app and its DMG
```

On the first run the app downloads its speech models (about 1.6 GB). To use models you already have, set `LECTERN_MODELS_DIR` to their folder before `npm run tauri dev`.

In `app/src-tauri`:

```sh
cargo fmt
cargo clippy --all-targets -- -D warnings
cargo test
```

Some tests run the real tools and are skipped by default. Run them with:

```sh
LECTERN_WHISPER=<path to whisper-cli> LECTERN_MODELS_DIR=<folder with the models> \
cargo test -- --ignored
```

Add `LECTERN_FFMPEG=<path to ffmpeg>` to give yt-dlp a specific ffmpeg, for example the bundled one in `app/src-tauri/binaries/`.

Before a pull request, run every check with `zsh scripts/check.sh`: type check, interface tests with coverage (including the rules on doc comments, function size and duplicated code), end-to-end tests, build, format, clippy and the Rust tests. To have git run it before each push:

```sh
git config core.hooksPath .githooks
```

Copied code fails the tests, but the same behaviour written a different way does not, so before a pull request also read `python3 scripts/functions.py` (every function with its description, sorted, or only those with the words given) and merge any two that do one job.

CI does not run on its own for this repository; [.github/workflows/ci.yml](.github/workflows/ci.yml) runs the app's checks on macOS and Windows and can be started by hand.

### Bundled tools

`npm run dmg` first runs `app/sidecars/build.mjs`, which builds or downloads the tools pinned in `app/sidecars/tools.json` into `app/src-tauri/binaries/` (not committed): yt-dlp (checksum and signature verified), a minimal LGPL ffmpeg and whisper.cpp, built from pinned commits. Their licences are bundled with the app.

### Documents

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the parts, one job step by step, and where each part lives.
- [docs/decisions](docs/decisions/README.md): why the main choices were made.
- [docs/RELEASING.md](docs/RELEASING.md): how a version is signed, notarized and published.
- [docs/TESTING.md](docs/TESTING.md): the three kinds of tests and how to add one.
- [app/shared/README.md](app/shared/README.md): the lists shared by Rust and the interface.
- [spikes/whisper-engine/README.md](spikes/whisper-engine/README.md): how the speech engine was chosen.

## Licence

Lectern is closed source. The cookie reader it uses is open source under the Apache-2.0 licence. The bundled tools keep their own licences.
