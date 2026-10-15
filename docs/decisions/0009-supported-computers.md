# 9. Supported computers

Status: accepted, 2026-10-15.

## Context

Every bundled tool (yt-dlp, ffmpeg, whisper.cpp) is built, signed and tested once per chip and system. Apple stopped selling Intel Macs in 2023, and a 1h45 lecture already takes several minutes on Apple Silicon (decision 1), so an Intel Mac without a fast GPU would be much slower. Almost every student's Windows laptop has an Intel or AMD processor; Windows laptops with an ARM processor are still rare.

## Decision

- macOS: Apple Silicon only, macOS 13 Ventura or later.
- Windows: x64 only, Windows 10 and 11.
- No Intel Macs and no Windows on ARM for now.

## Consequences

- One macOS build and one Windows build of each tool, and fewer combinations to test.
- The macOS bundle declares macOS 13 as its minimum, so older systems refuse to open it with the system's own message.
- Students with an Intel Mac cannot use Lectern; the website must say so before they pay.
- Revisit if beta testers or buyers ask for Intel Macs or Windows on ARM.
