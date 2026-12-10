# src Blueprint

## System Overview

`src/` is the full application source of this munder-difflin fork, an Electron desktop app that
wraps real CLI coding agents (Claude Code, Codex, Gemini, Grok, and others) in PTYs, coordinates
them through a git-backed "hive" (shared memory, mailboxes, task board), and renders their state
in a pixel-art office. The directory holds no files of its own — every line of source lives under
one of the five subdirectories below, split along the Electron process boundary (`main` /
`preload` / `renderer`) plus two process-independent layers (`core`, `shared`).

## Subdirectories & System Boundaries

- `core`: [./core/EGM.md](./core/EGM.md) — the host-independent engine: agent process lifecycle
  (`spawnAgent.ts`), the hook-intake server, an allow-listed git front end (`gitSafe.ts`) that runs
  every command against a throwaway private `.git`, and the AES-256-GCM secret-sealing layer. Takes
  its concrete Electron host through narrow injection seams (`setOfficePaths`, `setSecretCipher`,
  `setGitPrivateRoot`) rather than importing Electron directly — though several of its files
  (`fleet.ts`, `hookServer.ts`, `spawnAgent.ts`, `slackFiles.ts`) import from `../main`, so it is
  not a strictly lower layer than `main` today.
- `main`: [./main/EGM.md](./main/EGM.md) — the Electron main process: app entry point and ~200 IPC
  channels (`index.ts`), the `HiveManager` multi-agent coordination engine (`hive.ts`), PTY/git/
  worktree management, Slack and webhook ingestion, a loopback integration-secret broker, and the
  memory/knowledge-graph subsystems.
- `preload`: [./preload/EGM.md](./preload/EGM.md) — the Electron preload bridge: one flat `api`
  object of ~190 methods wrapping `ipcRenderer`, exposed to the renderer as `window.cth` via
  `contextBridge.exposeInMainWorld`. This is the entire main-to-renderer contract surface; nothing
  in `renderer` talks to `main` except through this object.
- `renderer`: [./renderer/EGM.md](./renderer/EGM.md) — the React + Pixi.js UI: agent roster and
  detail panels, the tabbed command-center workspace (terminal, files, git, tasks kanban), the
  pixel-art office scene, settings, triggers, and realtime voice. All renderer code lives under
  `renderer/src`; `renderer/` itself holds only `index.html`.
- `shared`: [./shared/EGM.md](./shared/EGM.md) — the cross-process contract layer: ~132 pure,
  dependency-injected type/validator modules (agent identity and provider presets, hire manifests,
  integration records, triggers, retention policies, task/ticket hygiene, token/usage limits)
  imported by both `main` and `renderer` so the two processes agree on shapes without either
  importing the other.

## Global Invariants

- `core`, `shared`, and `preload` perform no direct filesystem, process, or Electron-API access of
  their own except the few call sites each contract documents explicitly (`core/gitSafe.ts`,
  `core/hookServer.ts`, `shared/hiveRepo.ts`, `shared/ideBuffers.ts`) — everything else is a pure
  function or a type.
- All cross-process communication is funneled through the single preload surface
  (`contextBridge.exposeInMainWorld('cth', api)`); the renderer never reaches Electron or Node
  APIs by any other path.
- Secrets never cross a process boundary in the clear: `core/secrets.ts` and `core/sealedSecrets.ts`
  fail closed with no cipher registered, and `shared/integrations.ts`'s `IntegrationRecord` carries
  a `secretRef` handle rather than a value.
- Git is only ever invoked through `core/gitSafe.ts`'s allow-listed front end, run against a
  throwaway private `.git` rather than the user's real repository, as documented in `core/EGM.md`'s
  Invariants section.

## Global Side Effects

- `main` is the only directory that opens listening servers (`IntegrationBroker`, Slack/webhook
  servers, `TelemetryCollector`) and makes outbound network calls (Slack, GitHub, model/skill
  catalog fetches, PostHog analytics).
- `core/hookServer.ts` additionally opens a unix-domain-socket-plus-loopback-HTTP hook listener
  that `main`'s agent processes call back into.
- The on-disk "hive" state tree (registry, tasks, mailboxes, cost ledger) is written and committed
  to its own git history exclusively from `main` (`hive.ts`, `hiveCommitQueue.ts`).
- `renderer` and `preload` perform no direct disk or network I/O; every effect they cause is routed
  through an IPC call into `main`.

## System Verification

- Run: `npm run test:focused` (from `/Users/monish/Documents/StudioOS/app`)
- This repository has **no** `npm test` script; `test:focused` is the only test entry point
  declared in `package.json`.
