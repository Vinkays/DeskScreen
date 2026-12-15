# DeskScreen

<div align="center">
  <img src="resources/screenshot.jpg" width="40%" alt="DeskScreen provider window" />
</div>

**English** | [简体中文](./README.zh-CN.md)

![platform](https://img.shields.io/badge/platform-Windows%20%7C%20MacOS%20%7C%20Linux-lightgrey)

DeskScreen turns any device with a web browser into a second screen for your computer. The desktop app captures your screen or a single application window and streams it over WebRTC to the browser client; no plugin is needed on the viewing device. Traffic stays inside your local network.

Feature behaviour, the approval and direct-link key model, the project layout, differences from upstream and troubleshooting live in [FEATURES.md](./FEATURES.md) (written in Chinese).

## Requirements

- `node >= v23`
- `npm >= 10`
- host and viewer on the same LAN

## Getting started

```bash
npm i
cd src/client-viewer && npm i && cd ../..

npm run build
npm run start
```

After start, open the viewer URL shown in the app (for example `http://192.168.1.123:3131/569646`) or scan the QR code.

Use `npm run dev` for development. When only the viewer changed, `npm run buildClientViewer` followed by `npx electron-vite build` is much faster than a full build.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | dev mode, host and viewer with hot reload |
| `npm run build` | typecheck + build viewer + build host into `out/` |
| `npm run start` | preview the built app in a production-like mode |
| `npm run typecheck` | typecheck all three tsconfigs |
| `npm run build:win` / `build:mac` / `build:linux` | package for that platform |

## Usage

1. Pick a screen or a single application window in the source picker
2. Scan the QR code with the viewing device, or open the URL shown in the app
3. Approve the request on the host machine; the stream starts right away

New devices need a manual approval; devices that were granted a direct link key connect without a prompt.

## Starting with a custom local IP

Use `--local-ip` or `--ip` when the machine has several network interfaces. It only changes the address advertised in the QR code and the connection URL; Wi-Fi status still follows the real interface.

```powershell
# Windows
Start-Process "DeskScreen" -ArgumentList "--ip", "192.168.1.100"
```

```bash
# macOS
open -a "DeskScreen" --args --ip 192.168.1.100

# Linux
./DeskScreen-*.AppImage --ip 192.168.1.100
```

## License and attribution

Copyright (C) 2026 VinKay and the DeskScreen contributors.

Licensed under the **GNU Affero General Public License v3.0** — see [LICENSE](./LICENSE) and [NOTICE](./NOTICE).

DeskScreen is a modified distribution derived from [Deskreen Community Edition](https://github.com/pavlobu/deskreen), © Pavlo (Paul) Buidenkov, released under the same AGPL-3.0 license. The upstream licence and attribution are kept here because that licence requires it; the modifications in this repository are released under the same terms.

Bundled third-party work: Electron-Vite (MIT), React (MIT), Vite (MIT), electron-builder (MIT), Blueprint.js (Apache 2.0), simple-peer (MIT), tweetnacl (ISC), darkwire.io (MIT), and many others — with thanks to their maintainers.