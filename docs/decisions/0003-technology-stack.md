# 3. Technology stack

Status: accepted, 2026-10-14. This is the one place that lists the technologies; other documents link here.

| Part | Technology | Where |
| --- | --- | --- |
| Interface (everything visual) | **React 19 with TypeScript** (TSX), built by Vite | `app/src` |
| Interface tests | Vitest and React Testing Library, coverage at least 90% of lines | `app/tests` |
| Desktop shell | Tauri 2 | `app/src-tauri` |
| Job control and running the tools | Rust, in the Tauri app ([decision 2](0002-tools-run-from-rust.md)) | `app/src-tauri/src` |
| Browser logins | `lectern-cookie-reader`, our public Rust library, pinned to a release tag | [Lectern-HQ/lectern-cookie-reader](https://github.com/Lectern-HQ/lectern-cookie-reader) |
| Download | yt-dlp, bundled | |
| Audio | ffmpeg (an LGPL build for releases), bundled | |
| Transcription | whisper.cpp with the large-v3-turbo model ([decision 1](0001-whisper-engine.md)) | |
| Design | The Lectern design canvas; its colors, type and spacing are the tokens in `app/src/styles/tokens.css` | |

## Rules that follow

- All visual work is React components in TypeScript. No other UI framework, and no plain DOM code for screens.
- The interface never runs programs or reads files: it asks the Rust side through a few named commands.
- Logic that can be tested without a screen (for example the job model) is plain TypeScript, separate from the components.
- The command line prototype in `pipeline/` (Python, mlx-whisper) stays only until the app's own steps replace it.
