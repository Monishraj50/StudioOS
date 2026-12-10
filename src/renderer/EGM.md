# renderer

## Overview
Root of the Electron renderer process target. Contains only `index.html` (the Vite entry page: boot splash markup, Content-Security-Policy, bundled font setup, and the `<script type="module" src="./src/main.tsx">` mount point) with no recognized source files directly in this directory. All renderer source code lives under `src/`.

## Subdirectories & Boundaries
- `src`: [./src/EGM.md](./src/EGM.md) — renderer entry point (`App.tsx`, `main.tsx`) and all renderer feature code (components, hooks, store, scene, terminal, realtime, ide, markdown, i18n, design, integrations)
