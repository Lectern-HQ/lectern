# 2. The command line tools are started by the Rust side only

Status: accepted, 2026-10-14.

## Context

The app runs three programs: yt-dlp (download), ffmpeg (audio) and whisper.cpp (transcription). Tauri can let the window's code start them through its shell plugin, which the first plan assumed. Lectern also reads browser logins, so anything that can run programs is a high-value target.

## Decision

The window (TypeScript) never starts a program and has no shell or file system permission. It calls a few named commands on the Rust side (start a job, cancel it), and the Rust side starts the tools, follows their progress and reports it back.

Tools are found where the bundle puts them: next to the app's own program, or, for a tool shipped as a folder of files (yt-dlp), in a folder of its own in the bundle's `Resources`. Release builds never look on `PATH`, so a program with the same name elsewhere on the computer is never used. Development builds may use `PATH`.

## Consequences

- If a bug or injected text ever ran script in the window, it still could not run a program or read files.
- More of the job logic is in Rust; the TypeScript side keeps the screens and the job model it draws from.
- The window's permissions are checked by a test (`app/src-tauri/src/lib.rs`): adding a permission means changing that test on purpose.
- The bundled tools are declared in `tauri.conf.json` (`bundle.externalBin`) when they are added (#45 to #47).
