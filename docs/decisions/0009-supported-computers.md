# 9. Supported computers

Status: accepted, 2026-10-15. Revised 2026-11-29: Intel Macs are supported too.

## Context

Every bundled tool (yt-dlp, ffmpeg, whisper.cpp) is built, signed and tested once per chip and system. Apple stopped selling Intel Macs in 2023, and a 1h45 lecture already takes several minutes on Apple Silicon (decision 1), so an Intel Mac without a fast GPU is much slower. Almost every student's Windows laptop has an Intel or AMD processor; Windows laptops with an ARM processor are still rare.

Lectern ran on Apple Silicon only up to 0.4.1. On 29 Nov 2026 Luca decided to support Intel Macs too, accepting that they are slower.

## Decision

- macOS: one universal app for Apple Silicon and Intel Macs, macOS 13 Ventura or later.
- Windows: x64 only, Windows 10 and 11.
- No Windows on ARM for now.

## Consequences

- The macOS app and each bundled tool hold both architectures (arm64 and x86_64): ffmpeg and whisper.cpp are built once per architecture and joined with `lipo`; yt-dlp's macOS release is already universal. The universal app is built on GitHub (`.github/workflows/macos-universal.yml`, which also starts each tool as Intel under Rosetta), then signed and notarized on the release manager's Mac (docs/RELEASING.md).
- whisper.cpp's Intel half runs on the processor only, with AVX2, FMA and F16C, which every Intel Mac that runs macOS 13 has (2017 and later), and never AVX-512. Its Metal (GPU) code gave wrong text when run as Intel in the first test build, so it is left out there; Apple Silicon keeps Metal.
- On an Intel Mac the speech model runs much slower than on Apple Silicon: a lecture can take several times as long to transcribe. The website must say so before they pay.
- The download is about a fifth larger, as every program holds both architectures: the DMG went from 48 MB (0.4.1, Apple Silicon) to about 59 MB, the installed app from 113 MB to 140 MB.
- One update archive serves both: the update feed lists it for `darwin-aarch64` and `darwin-x86_64`.
- The macOS bundle declares macOS 13 as its minimum, so older systems refuse to open it with the system's own message.
- Revisit if buyers ask for Windows on ARM.
