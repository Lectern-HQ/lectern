# Decision records

One short file per decision, so the reasons are not lost. Copy [TEMPLATE.md](TEMPLATE.md) for a new one, with the next number.

| Number | Decision |
| --- | --- |
| [1](0001-whisper-engine.md) | Whisper engine: whisper.cpp |
| [2](0002-tools-run-from-rust.md) | The command line tools are started by the Rust side only |
| [3](0003-technology-stack.md) | Technology stack (React + TypeScript interface) |
| [4](0004-no-login-inside-the-app.md) | No login inside the app |
| [5](0005-own-cookie-reader.md) | Our own cookie reader instead of `rookie` |
| [6](0006-no-backend.md) | No accounts, no backend, no transcription on a server |
| [7](0007-open-source-cookie-reader.md) | Open source for the cookie reader only |
| [8](0008-pricing.md) | Pricing |
| [9](0009-supported-computers.md) | Supported computers: Apple Silicon and Intel Macs on macOS 13 or later (one universal app), Windows x64 |
| [10](0010-teacher-download-permission.md) | Ask whether the teacher allows downloads, until it can be checked |
| [11](0011-log-in-inside-when-the-browser-keeps-its-login.md) | Log in inside Lectern instead of reading a Chromium browser on Windows |
| [12](0012-sign-in-window-instead-of-cookies-txt.md) | The sign-in window replaces the `cookies.txt` route, on macOS too |
| [13](0013-gpu-on-windows.md) | The graphics chip on Windows: Vulkan, loaded at run time |
| [14](0014-windows-transcription-speed.md) | Transcription on Windows: one whisper.cpp thread per core, the f16 model kept |
| [15](0015-log-in-inside-by-default.md) | Log in inside Lectern by default, a browser's login only if turned on |
