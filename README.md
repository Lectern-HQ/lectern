# Lectern

Turns a university lecture recording you can already watch into a timestamped transcript, fully on your Mac.

Status: in development. The desktop app in `app/` runs the whole job (login, download, transcription, saving); its screens are being finished. Nothing is uploaded anywhere.

Only use Lectern on recordings you are allowed to download, for your own study.

## Desktop app

The app lives in `app/`: Tauri 2 with a **React and TypeScript** interface (Vite). The full stack is in [docs/decisions/0003-technology-stack.md](docs/decisions/0003-technology-stack.md); how the parts fit is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). What changed in each version is in [CHANGELOG.md](CHANGELOG.md), and how a release is made in [docs/RELEASING.md](docs/RELEASING.md).

```bash
cd app
npm install
npm run tauri dev      # opens the app with live reload
npm run tauri build    # builds Lectern.app (and the DMG)
npm test               # interface tests (Vitest, React Testing Library)
npm run coverage       # tests with coverage (fails below 90% of lines)
```

Needs Node 20 or newer and Rust. The app name and bundle id are in `app/src-tauri/tauri.conf.json`.
