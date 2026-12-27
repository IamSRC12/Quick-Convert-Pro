# Quick Convert Pro

<p align="center">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white" />
  <img alt="FFmpeg" src="https://img.shields.io/badge/FFmpeg-007808?style=flat-square&logo=ffmpeg&logoColor=white" />
  <img alt="Electron" src="https://img.shields.io/badge/Electron-47848F?style=flat-square&logo=electron&logoColor=white" />
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black" />
</p>

<p align="center"><b>Convert a whole folder in one pass.</b></p>


## Screenshots

| Dark Theme | Light Theme |
| :---: | :---: |
| ![Quick Convert Pro Dark UI](assets/preview.png) | ![Quick Convert Pro Light UI](assets/preview-light.png) |

---

## Overview

Batch file converter for **video, audio, image and data** formats. Ships as a **desktop app (Electron)** and a **web app**, plus a CLI, all backed by `ffmpeg` for media and built-in logic for `json`/`csv`/`txt`.

## 📥 Download

Grab the latest Windows build from the [**Releases**](https://github.com/IamSRC12/Quick-Convert-Pro/releases) page:

- **Quick Convert Pro Setup 2.0.0.exe** — installer (Start Menu / desktop shortcuts)
- **Quick Convert Pro 2.0.0.exe** — portable, no install

Both bundle `ffmpeg` — nothing else to install.

## ✨ Features

- Desktop app for Windows (installer + portable `.exe`), with `ffmpeg` bundled
- Batch conversion — drag many files at once and run them with **Convert All**
- Live **progress bar** per file (upload + conversion) with speed-tuned encodes
- **Light / dark theme** (warm golden light, near-black dark)
- Localhost-only server (`127.0.0.1`) with streaming disk uploads (2 GB cap), strict CSP headers, and safe DOM rendering
- Video, audio and image conversion via `ffmpeg`
- Video → audio extraction and video → GIF
- `json` ⇄ `csv` ⇄ `txt` conversion without any external tool
- CLI for scripting: single files or whole folders

## 🚀 Getting Started

Requires **Node.js 18+**. `ffmpeg` must be on your `PATH` for source runs (it is bundled inside the packaged app).

```bash
npm install
npm start            # launch the desktop app
npm run web          # or: web UI on http://127.0.0.1:5173
npm run dist         # build the Windows installer + portable exe (dist/)
# CLI:
node cli.js video.mp4 mp3
node cli.js ./myfolder png ./out
```

Windows one-click web launch: **`START.bat`**.

## 📁 Project Structure

```
Quick-Convert-Pro/
├── .github/workflows/
│   └── ci.yml            # syntax check + self-test CI workflow
├── lib/
│   └── convert.js        # format rules, ffmpeg args (async + progress), text conversion
├── public/               # web UI (index.html, app.js, styles.css, theme.js)
├── electron/
│   └── main.js           # desktop entry point
├── scripts/
│   └── prepare-ffmpeg.js # bundles ffmpeg/ffprobe for packaging
├── build/icon.png        # app icon
├── server.js             # localhost HTTP server + streaming /api/convert
├── cli.js                # command-line interface
├── selftest.js           # conversion logic self-test
└── START.bat
```

## 🧪 Tests

```bash
npm test
```

> **Packaging note:** `electron` (`^30.5.1`) and `electron-builder` (`^24.13.3`) are kept pinned to match the published `v2.0.0` Windows binaries. Upgrading them to the latest major versions is planned for the next binary rebuild release.

## 📄 License

Released under the [MIT License](LICENSE). © 2026 SRC ([@IamSRC12](https://github.com/IamSRC12)).
