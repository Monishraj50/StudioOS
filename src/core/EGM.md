# core

## Overview

`src/core` holds the host-independent engine of the Munder Difflin desktop app:
the pieces that start and supervise agent CLI processes, receive their hook
callbacks, run git safely against the user's repositories, and seal secrets at
rest. The modules here are written to load no Electron code — the Electron
process registers itself through narrow injection seams instead
(`[host.ts:OfficeHost]`, `[paths.ts:setOfficePaths]`, `[secrets.ts:setSecretCipher]`,
`[gitSafe.ts:setGitPrivateRoot]`, `[archiveSide.ts:adoptArchiveSide]`), and the
app's concrete host lives outside this folder at `src/main/electronHost.ts`
(`[host.ts]` header) and `src/main/electronPaths.ts` (`[paths.ts]` header).

The folder is flat — one directory, no subpackages — and splits into five
clusters:

- **Agent lifecycle**: `spawnAgent.ts` (the single entry door that resolves
  provider, worktree, resume session, secrets and env, then spawns the PTY),
  `agentDemand.ts` (idle-sleep / wake supervision), `agentIdentity.ts`,
  `engineModels.ts`, `codexHome.ts`, `contextTriggerTimer.ts`, `fleet.ts`.
- **Hook intake**: `hookServer.ts` (dual-transport hook listener: a unix-domain
  socket plus a loopback HTTP endpoint, both funnelled into one handler),
  `hookSockPlace.ts` (socket path-length and folder-permission rules).
- **Git safety**: `gitSafe.ts` (an allow-listed git front end that runs every
  command against a throwaway private `.git` so the user's own config and hooks
  can never execute), `worktreeBase.ts`, `hiveProjects.ts`, `guardedFile.ts`.
- **Secrets**: `secrets.ts` (AES-256-GCM cipher seam), `sealedSecrets.ts`
  (per-use sealed envelopes and the migration decision table),
  `integrationTest.ts`.
- **Workspace I/O**: `lastSessionSave.ts`, `slackFiles.ts`, `paths.ts`,
  `archiveSide.ts`.

Several modules depend outward on `../main/*` and `../shared/*`. `fleet.ts`,
`hookServer.ts`, `spawnAgent.ts` and `slackFiles.ts` all import from `../main`
(`[fleet.ts:imports]`, `[hookServer.ts:imports]`, `[spawnAgent.ts:imports]`,
`[slackFiles.ts:slackFileHelpers]`), so `core` is not a strictly lower layer
than `main` today.

## Interface

This directory has no subdirectories. The exported surface, by file:

### `spawnAgent.ts`

- `createSpawnAgent<O extends PtyOwner>(d: SpawnDeps<O>): (opts: AgentSpawnOptions, owner: O | null) => Promise<SpawnResult>` — the only
  entry point; everything else in the file is a closure over `SpawnDeps`
  `[spawnAgent.ts:createSpawnAgent]`
- `interface AgentRun<O extends PtyOwner>` — `opts`, `owner`, `provider`,
  `printMode`, `startedAt`, `resumed?`, `resumedSession?` `[spawnAgent.ts:AgentRun]`
- `type AgentSpawnOptions = SpawnOptions & { hive?; isolate?; mcpAs?; resume?; requireResume?; resumeSessionId?; provider?; noAutoInstall?; installNow?; loginScript?; manualSetup?; guidedSetup?; ownWorktreeOnly? }` `[spawnAgent.ts:AgentSpawnOptions]`
- `type SpawnResult = { ok; error?; cwd?; worktreePath?; resumeNotFound?; resumed?; seedPrompt?; cliMissing?; signedIn?; codexFolders? }` `[spawnAgent.ts:SpawnResult]`
- `interface SpawnDeps<O extends PtyOwner>` — the injected host: `ptyManager`,
  `launchEnvReady`, `ptyOwners`, `loginWatcher`, `enableCodexRemoteForSpawn`,
  `ptyToAgent`, `pendingInstallRelaunch`, `pendingCliMissing`,
  `pendingCliSetup`, `agentRuns`, `sendCliMissing`, `watchSignIn`,
  `endCliSetup`, `sendCliSetup`, `hive`, `workerWake`, `memory`, `knowledge`,
  `brokerGrants`, `worktreePaths`, `worktreeOrigins`, `worktreeBases`,
  `worktreeFinalizing`, `nextRestoreSlowSeq`, `isPackaged`, `BACKEND_KEY_ENV`,
  `providerKeyRef`, `syncKeepAwake`, `breakerToast`, `skillsResourceDir`,
  `findCodexHomeForSession`, `spawnFailReason`, `claudeHookTransport`,
  `readConfig`, `ensureClaudePermissionsAccepted`, `modelForRole`,
  `integrations`, optional `codexHold`, optional `noteSpawn` /
  `startedWithSkillsOff` `[spawnAgent.ts:SpawnDeps]`

### `hookServer.ts`

- `class HookServer` — `constructor(hive, getWebContents, getConfig, control?, breaker?, getStandingGoal?, onEvent?)`
  `[hookServer.ts:HookServer]`; public readonly `proof = new HookProofRecord()`
  `[hookServer.ts:proof]`; methods `start()`, `stop()`, `health()`,
  `ensureListening()`, `startHttp()`, `httpEndpoint()`, `stopHttp()`,
  `transcriptPath(agentId)`, `contextFor(agentId)`, `setUsageObserver`,
  `setFactsObserver`, `setRateLimitsObserver`, `setNotifier`
- `interface HookSocketHealth { path; listening; since; lastError; attempts; orphans }` `[hookServer.ts:HookSocketHealth]`
- `interface HookUsageEvent { agentId; event; transcriptPath; sessionId; model }` `[hookServer.ts:HookUsageEvent]`
- **HTTP route (the only one)**: `POST /hook/<agentId>`, matched by
  `/^\/hook\/([^/?#]+)$/`; 404 on non-POST or non-match, 401 on a bad token,
  413 over the body cap, 200 `application/json` on success
  `[hookServer.ts:onHttp]`. Bound via `server.listen(0, '127.0.0.1')`
  `[hookServer.ts:startHttp]`.
- **Hook event names present as literals**: `SessionStart`,
  `UserPromptSubmit`, `Stop`, `StopFailure`, `SessionEnd`, `PreCompact`,
  `PostCompact` `[hookServer.ts:LOGGED_HOOKS]`; plus `PostToolUse`,
  `PreToolUse`, `SubagentStop`, `Status`, `CostSample`, `Notification`,
  `PreInvocation`, and the `Unknown` fallback `[hookServer.ts:handle]`
- **IPC channels sent to the renderer**: `hive:modelUpdate`,
  `hive:contextUpdate`, `control:approvalRequest`, `hive:steerLanded`,
  `hive:hookEvent` `[hookServer.ts:handle, hookServer.ts:emitControl, hookServer.ts:steerLanded, hookServer.ts:emit]`

### `gitSafe.ts`

- `safeGit(cwd, args, opts?: SafeGitOptions): Promise<SafeGit>` — the gate every
  git/gh invocation passes through `[gitSafe.ts:safeGit]`
- `GIT_COMMANDS` — the subcommand allow list: `status`, `diff`, `switch`,
  `reset`, `log`, `show`, `rev-parse`, `rev-list`, `branch`, `for-each-ref`,
  `merge-base`, `diff-tree`, `cat-file`, `ls-tree`, `ls-files`,
  `count-objects`, `update-index`, `worktree`, `config`, `add` (hive, temp),
  `commit` (hive, temp), `rm` (hive), `gc` (hive), `reflog` (hive), `var`
  (temp) `[gitSafe.ts:GIT_COMMANDS]`
- `setGitPrivateRoot`, `gitPrivateRoot`, `resolveProgram`, `emptyHooksDir`,
  `gitFixedConfig`, `gitSafeArgs`, `gitSafeEnv`, `gitInitSync`,
  `withCommandFlags`, `agentBranchFor`, `isTempWorktree`, `findRepo`,
  `makePrivateRepo`, `isPartialCloneAt`, `partialCloneRefusal`, `mapPrivatePath`
- `interface RepoPlace { top; gitDir; commonDir }` `[gitSafe.ts:RepoPlace]`;
  `interface PrivateRepo { base; commonDir; configText; env }` `[gitSafe.ts:PrivateRepo]`;
  `interface SafeGitOptions { timeoutMs?; hive?; program? }` `[gitSafe.ts:SafeGitOptions]`;
  `type SettingsCarried = 'nothing' | 'carried' | 'not-carried'` `[gitSafe.ts:SettingsCarried]`;
  `interface SafeGitDone { settings }` `[gitSafe.ts:SafeGitDone]`; `type SafeGit`
  (ok-discriminated union exposing `program`, `args`, `env`, `cwd`, `fix`,
  `done`) `[gitSafe.ts:SafeGit]`
- Refusal message constants: `NOT_A_REPOSITORY`, `EXCLUDE_REFUSED`,
  `PARTIAL_CLONE`, `PARTIAL_CLONE_BY_MARKS`, `PARTIAL_CLONE_UNSURE`

### Secrets

- `secrets.ts`: `interface SecretCipher { available(); encrypt(plaintext): Buffer; decrypt(ciphertext): string; readonly sealed?: true }`,
  `setSecretCipher(cipher | null)`, `secretCipher()`, `createKeyCipher(key: Buffer)`
  `[secrets.ts:SecretCipher, secrets.ts:setSecretCipher, secrets.ts:secretCipher, secrets.ts:createKeyCipher]`
- `sealedSecrets.ts`: `type SecretUse = { kind: 'http'; url } | { kind: 'env' } | { kind: 'app' } | { kind: 'held'; url } | { kind: 'held-env' }`
  `[sealedSecrets.ts:SecretUse]`; `sealSecret`, `readSealed`, `openSealed`,
  `releaseHeld`, `isEnvelope`, `baseAddress`, `encodeStoreKey`,
  `decodeStoreKey`, `storeCipher`, `movable`, `sharesRun`, `decideMove`,
  `maskSecret`; `type SecretSink`, `type MoveDecision`, `interface MoveFacts`;
  constants `MOVABLE_MAX_BYTES = 4096`, `MAX_SECRET_CHARS = 64 * 1024`,
  `SECRET_TOO_LONG`, `MOVE_MAX_ENTRIES = 200`
- `integrationTest.ts`: `draftForTest(payload): { rec: IntegrationRecord; secret: string } | { error: string } | null`
  `[integrationTest.ts:draftForTest]`

### Host seams and small modules

- `host.ts`: `interface PtyOwner { send(channel, ...args): void; isDestroyed(): boolean }`,
  `interface OfficeHost { readonly version; readonly packaged; harnessHome(); readConfig(); emit(channel, payload); notify(title, body) }`
  `[host.ts:PtyOwner, host.ts:OfficeHost]`
- `paths.ts`: `interface OfficePaths { userData(); bundled(name: BundledName) }`,
  `type BundledName = 'kg.cjs' | 'kg-core.cjs' | 'skills' | 'models' | 'md-slack-reply.cjs'`,
  `setOfficePaths`, `officePaths` `[paths.ts:OfficePaths, paths.ts:BundledName, paths.ts:setOfficePaths, paths.ts:officePaths]`
- `hookSockPlace.ts`: `hookSockTooLong`, `shortHookSockPath`,
  `isShortHookSockPath`, `prepareHookSockFolder`
- `agentDemand.ts`: `DEFAULT_AGENT_IDLE_MINUTES = 60`, `agentIdleMinutes`,
  `interface DemandWiring`, `class AgentDemand` (`touch`, `starting`, `wake`,
  `tick`) `[agentDemand.ts:AgentDemand]`
- `agentIdentity.ts`: `agentIdentity(meta, dir, root)`,
  `HIVE_IDENTITY_FILE = 'hive-identity.md'`, `writeCursorIdentity(dir, brief)`
- `engineModels.ts`: `type EngineSignIn = 'signed-in' | 'signed-out' | 'unknown'`
  `[engineModels.ts:EngineSignIn]`, `interface EngineModel`,
  `interface EngineModelsRow`, `interface EngineModelsAnswer`,
  `SIGN_IN_KEEP_MS = 5 * 60_000`, `catalogProvidersWith`, `modelsOf`,
  `engineModelsText`, `interface EngineModelsDeps`, `createEngineModels`.
  No model id or provider-name literal exists in this file — the only
  provider-id literal is the excluded `'custom'`; ids come from
  `../shared/modelCatalog.json`, `AGENT_PROVIDER_PRESETS` and `ENGINE_NAME`
  at runtime `[engineModels.ts:catalogProvidersWith, engineModels.ts:createEngineModels]`
- `contextTriggerTimer.ts`: `type ContextAction = 'compact' | 'clear'`,
  `interface ContextTriggerTimerDeps`, `interface ContextTriggerTimer`
  (`sync`, `clear`, `setLastRun`), `createContextTriggerTimer`
- `codexHome.ts`: `findCodexHomeForSession(sessionId, siblingsRoot): string | null`
- `fleet.ts`: `interface FleetDeps`, `writeFleet(d): void`
- `guardedFile.ts`: `guardHolds(_file, opened)`, `READ_FLAGS`,
  `openGuarded(file): number | null`
- `worktreeBase.ts`: `BASE_FILE = 'md-base'`, `isBaseName`, `worktreeGitDir`,
  `recordWorktreeBase`, `readWorktreeBase`
- `hiveProjects.ts`: `HIVE_PROJECTS_DIR = 'projects'`, `hiveProjectsDir`,
  `inHiveProjects`, `projectFolderName`, `makeHiveProjectFolder`,
  `defaultHiveProjectFolder`
- `lastSessionSave.ts`: `handoffPathOf`, `lastSessionPathOf`,
  `interface LastSessionSaved`, `interface LastSessionStrict`,
  `saveLastSessionAt(target, save, strict?)`
- `slackFiles.ts`: `type SlackLocalFile`, `SLACK_FILE_MAX_BYTES = 10 * 1024 * 1024`,
  `SLACK_DOWNLOAD_TIMEOUT_MS = 12_000`, `sanitizeSlackFilename`,
  `downloadSlackFile`, `downloadSlackFiles`
- `archiveSide.ts`: `adoptArchiveSide(side, gitDir): void`

## Invariants

### Git execution (`gitSafe.ts`)

- Only subcommands that are own properties of `GIT_COMMANDS` run; anything else
  is refused with `git <sub> is not a command the app runs here; git was not run`
  `[gitSafe.ts:withCommandFlags, gitSafe.ts:safeGit]`
- No pre-subcommand option other than `-c key=value` is accepted — no `-C`, no
  `--git-dir` `[gitSafe.ts:withCommandFlags]`
- Commands marked `hive` or `temp` run only as the hive, or in a proven temp
  worktree in an exact teardown form: `add` must be `['-A']`, `commit` must be
  length 3 beginning `--no-verify -m`, `var` must be `['GIT_COMMITTER_IDENT']`
  `[gitSafe.ts:tempFormOk]`
- `worktree` is limited to `add`/`list`, and `remove` only with `--force`
  `[gitSafe.ts:worktreeOk]`; `ls-tree` to the exact 5-argument form
  `-z --full-tree <rev> -- :(literal)...` `[gitSafe.ts:lsTreeOk]`
- `git config` is limited to `--local`, `--get`, `--get-all`, `--add`,
  `--replace-all`, `--unset`, `--unset-all`, `-z`, with the key (and value)
  passing `gitConfigKeyKnown`/`gitConfigAllowed`
  `[gitSafe.ts:CONFIG_FLAGS, gitSafe.ts:configCall]`
- `findRepo` refuses a symlinked `.git`, a `.git` directory containing
  `commondir`, a linked worktree whose `commondir` is not `../..` or whose
  `gitdir` does not point back, and a submodule gitdir without a
  `/.git/modules/` segment `[gitSafe.ts:findRepo]`
- `safeGit` refuses when the resolved `git`/`gh` binary lives inside the work
  tree: `git on PATH is inside this folder; git was not run`
  `[gitSafe.ts:safeGit, gitSafe.ts:insideFolder]`
- `switch`, `reset` and `worktree add` are refused in a partial clone, and the
  partial-clone test fails closed to `unsure` whenever object folders cannot be
  listed `[gitSafe.ts:partialCloneBy, gitSafe.ts:partialCloneRefusal]`
- Hard caps: `info/exclude` at `EXCLUDE_MAX_BYTES` (1 MiB), config listing at
  `CONFIG_LIST_MAX` (8 MiB), any internal git run at `OWN_OUTPUT_MAX` (64 MiB,
  after which the process group is SIGKILLed), alternates walk at
  `ALTERNATES_DEPTH` (5) / `ALTERNATES_LOOK_MAX` (4096) / `ALTERNATES_OUTPUT_MAX`
  (1 MiB), stale private roots swept at `STALE_PRIVATE_MS` (6 h)
  `[gitSafe.ts:EXCLUDE_MAX_BYTES, gitSafe.ts:CONFIG_LIST_MAX, gitSafe.ts:OWN_OUTPUT_MAX, gitSafe.ts:ALTERNATES_DEPTH, gitSafe.ts:STALE_PRIVATE_MS]`
- `LINKED_DIRS` is exactly `objects, refs, logs, worktrees, reftable, lfs` and
  `LINKED_FILES` exactly `packed-refs, shallow, HEAD`; `hooks`, `branches`,
  `remotes`, `modules` and `info/attributes` are never linked into the private
  repo `[gitSafe.ts:LINKED_DIRS, gitSafe.ts:LINKED_FILES, gitSafe.ts:makePrivateRepo]`
- `carryOver` writes nothing and answers `not-carried` when it cannot read the
  copy, when either config listing failed, or when the real config is not a
  regular file; only allow-listed keys are ever written back
  `[gitSafe.ts:carryOver]`
- Hive `add`/`commit`/`rm` require a successful `dropGitlinks` first
  `[gitSafe.ts:safeGit, gitSafe.ts:dropGitlinks]`
- `gitPrivateRoot` creates at mode `0o700` and refuses a non-directory root
  `[gitSafe.ts:gitPrivateRoot]`

### Hook intake (`hookServer.ts`, `hookSockPlace.ts`)

- One newline-delimited hook frame may be at most
  `MAX_HOOK_FRAME_BYTES = 256 * 1024` bytes; the same cap applies to HTTP
  bodies accumulated across chunks (413) `[hookServer.ts:MAX_HOOK_FRAME_BYTES, hookServer.ts:serve, hookServer.ts:onHttp]`
- A socket path longer than 100 bytes is never bound `[hookSockPlace.ts:hookSockTooLong, hookServer.ts:bind]`
- The socket file is created under a narrowed `process.umask(0o177)` restored in
  `finally`, then `chmodSync(sock, 0o600)` on non-win32 `[hookServer.ts:bind]`
- The HTTP token is a per-app-run `randomBytes(32).toString('hex')`, compared as
  the full `Bearer <token>` string with a length check before `timingSafeEqual`;
  a rejected token is never logged `[hookServer.ts:httpToken, hookServer.ts:httpTokenOk, hookServer.ts:onHttp]`
- A live stranger's socket is never stolen: an existing path whose probe answers
  `other` fails with `EADDRINUSE`; only a non-live stale file is removed, and a
  symlink at the path has the link (never its target) removed
  `[hookServer.ts:bind, hookServer.ts:probe]`
- `health().listening` is true only when `server.listening && bound !== null` —
  the socket file existing proves nothing; while bound, the path must still
  resolve to the same `(dev, ino)` `[hookServer.ts:health, hookServer.ts:sameMark, hookServer.ts:ensureListening]`
- A listener whose path a live stranger now owns is `unref()`ed into `orphans`
  and never closed, because libuv unlinks by name `[hookServer.ts:detach]`
- Bind retry back-off is `BIND_RETRY_MS = [500, 1_000, 2_000, 4_000, 8_000]`,
  with exactly one toast per outage `[hookServer.ts:BIND_RETRY_MS, hookServer.ts:fail]`
- Both transports run the same `handle()`, so a reply cannot depend on how the
  hook arrived; the ownership ping is answered in `serve()` and never reaches
  `handle()` `[hookServer.ts:serve, hookServer.ts:onHttp]`
- An HTTP payload naming an agent keeps it; the URL id only fills a missing one
  `[hookServer.ts:onHttp]`
- At most one `additionalContext` is returned per hook, merging
  style / identity / roster / goal / steer in that fixed order
  `[hookServer.ts:handle]`
- Operator HALT is checked before session recording, cost, breaker and drain
  logic `[hookServer.ts:handle]`; `Status` and `CostSample` return early so
  telemetry cannot trip those paths `[hookServer.ts:handle]`
- A steer counts as delivered only after the reply carrying it is written; an
  undelivered steer is returned via `control.returnSteer`
  `[hookServer.ts:steerLanded, hookServer.ts:serve, hookServer.ts:onHttp]`
- The HTTP listener lives for the whole app run — `stop()` and re-binds never
  touch it, since a new port would strand running agents; `startHttp()` is
  idempotent `[hookServer.ts:stop, hookServer.ts:startHttp, hookServer.ts:stopHttp]`
- Prompt text is never logged; only `promptTail(...)` and its length
  `[hookServer.ts:handle, hookServer.ts:emit]`
- The socket folder must be a real directory owned by this uid with no
  group/other access, and an unsafe pre-existing folder is never repaired
  `[hookSockPlace.ts:prepareHookSockFolder]`

### Agent spawn (`spawnAgent.ts`)

- `await launchEnvReady()` runs first so no agent starts before the login
  shell's PATH resolves; `opts.cwd = expandTilde(opts.cwd)` happens exactly once
  at the entry door `[spawnAgent.ts:spawnAgentCore]`
- A spawn into a worktree whose teardown promise is still pending awaits that
  promise `[spawnAgent.ts:worktreeFinalizing]`
- Missing-CLI detection is strictly pre-spawn and before worktree/hive setup, so
  teardown is a no-op; a missing binary without `installNow` only draws the card
  and installs nothing `[spawnAgent.ts:spawnAgentCore, spawnAgent.ts:opts.installNow]`
- Isolation requires `opts.isolate === true && await isRepo(opts.cwd)`; the
  renderer-supplied id is slugified and the resolved worktree path must start
  with `resolve(wtRoot) + sep` or isolation is refused
  `[spawnAgent.ts:opts.isolate, spawnAgent.ts:wtPath]`
- `ownWorktreeOnly` refuses before hive provisioning:
  `no worktree of its own could be made, and it may not run in the folder it was given`
  `[spawnAgent.ts:ownWorktreeOnly]`
- `requireResume === true && !didResume` returns
  `Existing session could not be resumed; no replacement process was started.`
  — nothing is spawned `[spawnAgent.ts:opts.requireResume]`
- `--resume` attaches only for a candidate whose transcript exists (already or
  after seeding); a session the CLI already refused is never handed back
  `[spawnAgent.ts:pickResumableSession, spawnAgent.ts:hive.isRefusedSession]`
- Codex resume requires `resume` as argv[0] with the session id before the
  positional prompt, and a `CODEX_HOME` that actually owns the session
  `[spawnAgent.ts:rsub, spawnAgent.ts:findCodexHomeForSession]`
- BYOK is least-privilege: only the key for the model slug's provider prefix is
  injected when that prefix maps through `PREFIX_BACKEND`
  `[spawnAgent.ts:BACKEND_KEY_ENV]`
- Custom secrets never override the harness's own env vars, and the GitHub env
  is applied after them `[spawnAgent.ts:customSecretEnv]`
- Hive provisioning and Claude permission pre-acceptance are wrapped so they
  never block a spawn `[spawnAgent.ts:hive.ensureAgent, spawnAgent.ts:ensureClaudePermissionsAccepted]`
- The broker grant is minted after every step that could still refuse, so a
  refusal leaves no live token `[spawnAgent.ts:brokerGrants.grant]`

### Secrets (`secrets.ts`, `sealedSecrets.ts`)

- `createKeyCipher` throws `the secret key must be 32 bytes` for anything else;
  algorithm is literally `aes-256-gcm` with `IV_BYTES = 12` fresh random bytes
  per secret and a `TAG_BYTES = 16` tag verified on every read. No key-derivation
  function appears in the file — the 32-byte key is supplied by the host
  `[secrets.ts:createKeyCipher, secrets.ts:IV_BYTES, secrets.ts:TAG_BYTES]`
- Blob layout is `VERSION(1) | nonce(12) | tag(16) | ciphertext`; a short blob or
  wrong version byte throws `not a secret this cipher wrote`
  `[secrets.ts:createKeyCipher, secrets.ts:VERSION]`
- Fail-closed: with no cipher registered, `secretCipher()` returns `NONE`, whose
  `available()` is false and whose `encrypt`/`decrypt` throw
  `no secret cipher is registered` `[secrets.ts:NONE, secrets.ts:secretCipher]`
- Envelope format is the literal prefix `s1:` plus base64 of the AES-256-GCM
  ciphertext of `{ r: ref, u: use, v: value }`; `readSealed` requires
  `j.r === ref` `[sealedSecrets.ts:ENVELOPE_PREFIX, sealedSecrets.ts:readSealed]`
- `openSealed` refuses `held` and `held-env` outright, and for `http`/`held`
  requires the asked URL to `baseAddress`-normalize to exactly the sealed URL
  `[sealedSecrets.ts:openSealed]`
- `baseAddress` accepts only `http:`/`https:` URLs up to 2048 chars with empty
  username and password and a non-empty hostname
  `[sealedSecrets.ts:baseAddress]`
- Store-key text is 64 hex chars grouped by `KEY_GROUP = 8` with
  `KEY_MARK = '\u001f'` after each group (total 72 chars); `0x1F` is chosen above
  `0x10` because the keychain cipher pads with `0x01..0x10`
  `[sealedSecrets.ts:encodeStoreKey, sealedSecrets.ts:decodeStoreKey, sealedSecrets.ts:KEY_MARK]`
- `movable` requires 1..4096 printable chars in `0x20..0x7e`; migration looks at
  a file holding at most `MOVE_MAX_ENTRIES = 200` entries; `sharesRun` treats any
  shared 16-char run as one of the app's own keys
  `[sealedSecrets.ts:movable, sealedSecrets.ts:MOVE_MAX_ENTRIES, sealedSecrets.ts:sharesRun]`
- `maskSecret` reveals only the length below 12 characters
  `[sealedSecrets.ts:maskSecret]`
- `draftForTest` uses only the typed token and forces `createdAt`/`updatedAt` to
  `0`, so a kept key never goes where a draft says
  `[integrationTest.ts:draftForTest]`

### Filesystem and workspace

- `openGuarded` opens with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK` and asks the
  opened handle's `fstat` (not the name) whether it is a regular file, closing
  the fd when the guard fails `[guardedFile.ts:READ_FLAGS, guardedFile.ts:guardHolds, guardedFile.ts:openGuarded]`
- `saveLastSessionAt` returns null unless `target` is absolute; under `strict`
  the transcript must realpath inside the transcript root and be a plain file,
  the target's parent must be a directory by `lstat`, the write path is rebuilt
  from `realpathSync(dirname) + basename`, and the temp file is created
  exclusively with `open(tmp, 'wx', 0o600)`. The replace is always
  write-temp-then-`rename`
  `[lastSessionSave.ts:saveLastSessionAt, lastSessionSave.ts:transcriptIn, lastSessionSave.ts:inside]`
- `isBaseName` requires 1..200 chars matching `/^[A-Za-z0-9._/-]+$/`, not
  starting with `-`, containing no `..`, not ending with `/` or `.lock`;
  `readWorktreeBase` re-validates so a tampered `md-base` is not trusted
  `[worktreeBase.ts:isBaseName, worktreeBase.ts:readWorktreeBase]`
- `worktreeGitDir` requires `.git` to be a *file* matching
  `/^gitdir:\s*(.+?)\s*$/m`, so a main checkout never gets a base file
  `[worktreeBase.ts:worktreeGitDir]`
- `projectFolderName` caps at 64 chars, lowercases, maps anything outside
  `[a-z0-9._-]` to `-`, and defaults to `project`
  `[hiveProjects.ts:projectFolderName]`
- `projects` itself is never a project, and `makeHiveProjectFolder` throws
  unless `inHiveProjects(root, folder)`; when the hive is itself a git repo the
  project top must become its own repo or the call throws
  `[hiveProjects.ts:inHiveProjects, hiveProjects.ts:makeHiveProjectFolder, hiveProjects.ts:ownRepo]`
- Git is started only through `core/gitSafe.ts` `[hiveProjects.ts:ownRepo]`
- `officePaths()` throws
  `office paths are not set: the host must call setOfficePaths() before the config or a store is read`
  rather than guessing a folder `[paths.ts:officePaths]`
- `shortHookSockPath` is deterministic: sha256 of the hive root, hex, first 16
  chars, prefixed `md-hive-` `[hookSockPlace.ts:shortHookSockPath]`

### Supervision and telemetry

- `agentIdleMinutes` falls back to `DEFAULT_AGENT_IDLE_MINUTES` unless the value
  is a finite number `>= 1` `[agentDemand.ts:agentIdleMinutes]`
- `touch` is monotonic (`Math.max(at, existing)`); `wake` is idempotent per id
  and registers its pending promise before the work runs, so a synchronous start
  failure is still tracked `[agentDemand.ts:touch, agentDemand.ts:wake]`
- `wake` throws `${id} did not start` and `tick` throws `${id} is still running`
  when the wiring did not take effect; `sleeping(...)` is only called after those
  checks `[agentDemand.ts:wake, agentDemand.ts:tick]`
- `sync()` clears before arming, so calling it twice never stacks timers; the
  cadence is two-phase (`setTimeout` for the remainder, then `setInterval`) and
  a half with no recorded run is stamped `now`, not epoch, so a first start
  waits a full cadence. The rule is re-read at fire time
  `[contextTriggerTimer.ts:sync, contextTriggerTimer.ts:fire]`
- A sign-in status command runs at most once per `SIGN_IN_KEEP_MS` (5 min) per
  engine; an uninstalled engine is reported `unknown`, never `signed-out`; a
  failing check resolves `unknown` `[engineModels.ts:SIGN_IN_KEEP_MS, engineModels.ts:signIn, engineModels.ts:createEngineModels]`
- Row ordering is `ready(0) < unknown(1) < out(2) < missing(3)`
  `[engineModels.ts:ORDER]`
- `writeFleet` returns early unless `hive.enabled()` and is wrapped so it never
  throws into the timer; only agents where `isLive(a) || a.sleeping` are
  included; the snapshot is documented PII-free `[fleet.ts:writeFleet]`
- `findCodexHomeForSession` requires a session id matching
  `/^[0-9a-fA-F][0-9a-fA-F-]{15,}$/` and swallows every failure to `null`
  `[codexHome.ts:findCodexHomeForSession]`
- `adoptArchiveSide` only adopts when `join(gitDir, 'HEAD')` exists, and must
  run at start before the condenser's first pass `[archiveSide.ts:adoptArchiveSide]`
- Slack downloads: `https:` only, `Bearer <botToken>` attached only when
  `isSlackHost(hostname)` is true, 10 MB cap, 12 s inactivity timeout, redirect
  budget `SLACK_FILE_MAX_REDIRECTS`, HTML auth stubs never saved, and unlink
  must happen after the write stream's `close` so `null` always means nothing
  was kept `[slackFiles.ts:downloadSlackFile, slackFiles.ts:SLACK_FILE_MAX_BYTES, slackFiles.ts:SLACK_DOWNLOAD_TIMEOUT_MS]`
- `sanitizeSlackFilename` takes the basename only, replaces `[^\w.\-]` with `_`,
  replaces a leading dot, slices to 200 chars, and prefixes a 4-byte random hex
  tag `[slackFiles.ts:sanitizeSlackFilename]`

## Side Effects

### Process spawning

- `spawnAgent.ts` spawns a PTY three distinct ways: the installer PTY
  (`shellScript: buildMissingCliScript(...)`), the login/manual-setup PTY
  (`shellScript: opts.loginScript`), and the real agent spawn
  `ptyManager.spawn(opts, owner)` `[spawnAgent.ts:ptyManager.spawn]`
- `spawnAgent.ts` executes the provider CLI's sign-in check with the agent's own
  env `[spawnAgent.ts:checkSignedIn]` and makes a timeout-bounded network call
  to resolve a Node installer when npm is absent or too old
  `[spawnAgent.ts:resolveNodeInstaller]`
- `gitSafe.ts` spawns git/gh (`spawn` detached off Windows, SIGKILL of the
  process group on timeout or over-cap) `[gitSafe.ts:own]` and `spawnSync` for
  `init`/`commit` `[gitSafe.ts:gitInitSync]`
- `hiveProjects.ts` initializes a repo and makes one empty commit via
  `gitInitSync(top, PROJECT_GIT_ARGS, 'Project folder made by Munder Difflin')`
  `[hiveProjects.ts:ownRepo]`

### Filesystem

- `gitSafe.ts` creates the private root (`mkdirSync` mode `0o700`), `mkdtemp`s
  `md-git-*` bases, writes `config` and `info/exclude` at `0600`, symlinks (or
  copies, on Windows) the linked dirs/files, `rmSync`s the base on failure and
  at `done()`, and sweeps stale `md-git-*` folders
  `[gitSafe.ts:gitPrivateRoot, gitSafe.ts:makePrivateRepo, gitSafe.ts:safeGit]`
- `gitSafe.ts` **writes the user's real repository**: `update-index
  --force-remove` removes gitlinks from the hive index
  `[gitSafe.ts:dropGitlinks]`, `carryOver` writes allow-listed keys back into
  the real config file `[gitSafe.ts:carryOver]`, and on Windows `copyBack`
  renames the private `packed-refs` over the real one `[gitSafe.ts:copyBack]`
- `hookServer.ts` creates and removes the socket file, mutates
  `process.umask(0o177)` around `listen` (restored in `finally`), `chmod`s the
  socket to `0o600`, and removes symlinks/stale sockets at the path
  `[hookServer.ts:bind]`
- `hookSockPlace.ts` `mkdirSync`s the socket folder at mode `0o700` and
  `chmodSync`s it only when this call created it `[hookSockPlace.ts:prepareHookSockFolder]`
- `spawnAgent.ts` creates a git worktree under
  `<harnessHome>/worktrees/<slug>`, links its dependencies, and discards it when
  a Codex hold refuses the start
  `[spawnAgent.ts:addWorktree, spawnAgent.ts:linkWorktreeDeps, spawnAgent.ts:discardNewWorktree]`;
  it also copies a session transcript into the target Claude project dir
  `[spawnAgent.ts:seedSessionTranscript]`
- `agentIdentity.ts` writes `<dir>/.cursor-hive/.cursor-plugin/plugin.json` and
  `<dir>/.cursor-hive/rules/identity.mdc` `[agentIdentity.ts:writeCursorIdentity]`
- `lastSessionSave.ts` streams the transcript with `createReadStream` +
  `readline`, writes a temp file (`wx`, `0600` under strict) and `rename`s it
  over `last-session.md` `[lastSessionSave.ts:saveLastSessionAt]`
- `worktreeBase.ts` writes `<repo>/.git/worktrees/<name>/md-base`
  `[worktreeBase.ts:recordWorktreeBase]`
- `hiveProjects.ts` `mkdirSync(folder, { recursive: true })` `[hiveProjects.ts:makeHiveProjectFolder]`
- `fleet.ts` writes `<hive>/fleet.json` via `hive.writeFleetSnapshot` and kicks
  a background refresh of `<hive>/cost-ledger.jsonl` `[fleet.ts:writeFleet]`
- `slackFiles.ts` `mkdirSync`s the destination, streams to
  `createWriteStream(destPath)` and `unlinkSync`s on discard `[slackFiles.ts:downloadSlackFile]`
- `codexHome.ts` walks `<sibling>/.codex/sessions` recursively and reads
  `state_5.sqlite` / `state_5.sqlite-wal` into memory `[codexHome.ts:findCodexHomeForSession]`
- `guardedFile.ts` returns a raw fd the caller must close `[guardedFile.ts:openGuarded]`

### Network and IPC

- `hookServer.ts` binds a unix-domain/named-pipe listener and an HTTP server on
  `127.0.0.1` at an ephemeral port, opens outbound probe connections to its own
  socket, and destroys oversized connections
  `[hookServer.ts:bind, hookServer.ts:startHttp, hookServer.ts:probe, hookServer.ts:serve]`
- `hookServer.ts` sends renderer IPC on `hive:modelUpdate`,
  `hive:contextUpdate`, `control:approvalRequest`, `hive:steerLanded` and
  `hive:hookEvent`, and fires native desktop notifications through the
  host-supplied notifier `[hookServer.ts:emit, hookServer.ts:notify]`
- `slackFiles.ts` makes outbound HTTPS GETs to the URL returned by
  `slackFileHelpers.slackFileUrl(file)` and to each redirect target; no URL or
  endpoint literal exists in the file `[slackFiles.ts:downloadSlackFile]`

### Injected-state mutation

- `hookServer.ts` mutates the injected `HiveManager` (`recordSession`,
  `appendCostLedger`, `appendLog`), `CircuitBreaker` (`recordToolUse`,
  `recordUserPrompt`, `recordCompactStart`, `recordCompactEnd`) and
  `ControlRegistry` (`takeSteer`, `returnSteer`) `[hookServer.ts:handle, hookServer.ts:serve]`
- `spawnAgent.ts` mutates the caller's `opts` object in place (`cwd`, `hive`,
  `provider`, `args`, `env`), mutates the host registries (`ptyToAgent`,
  `ptyOwners`, `agentRuns`, `worktreePaths`, `worktreeOrigins`,
  `worktreeBases`, the three pending maps), sets
  `process.env[bridge.baseUrlEnv]` for the proxy bridge, mints and releases
  broker tokens, and emits analytics (`agent_spawn_attempted`,
  `agent_spawn_failed`, `agent_install_started`, `agent_spawned`)
  `[spawnAgent.ts:spawnAgentCore, spawnAgent.ts:brokerGrants, spawnAgent.ts:analytics.track]`
- `archiveSide.ts` mutates shared module state via `setArchiveSide(side)`
  `[archiveSide.ts:adoptArchiveSide]`

### Module-level mutable state

- `gitSafe.ts`: `privateRootSource`, `privateRootReady`, `ownTempRoots`,
  `resolvedPrograms`, `noHooks`, `nestedInHive` — plus a
  `process.once('exit', removeOwnTempRoots)` handler registered on first temp
  root creation `[gitSafe.ts:privateRootReady, gitSafe.ts:ownTempRoots, gitSafe.ts:nestedInHive, gitSafe.ts:removeOwnTempRoots]`
- `paths.ts`: `let registered: OfficePaths | null` `[paths.ts:registered]`
- `secrets.ts`: `let registered: SecretCipher | null`, plus `randomBytes(12)`
  per encrypt `[secrets.ts:registered, secrets.ts:createKeyCipher]`
- `engineModels.ts`: `bakedCatalog` JSON loaded at module load, and a
  closure-level cache of sign-in promises `[engineModels.ts:imports, engineModels.ts:createEngineModels]`
- `agentDemand.ts`: instance `pending` / `active` maps `[agentDemand.ts:AgentDemand]`
- `contextTriggerTimer.ts`: a `timers` map plus a cached `lastRun` record, with
  `setTimeout`/`setInterval` created and cleared `[contextTriggerTimer.ts:createContextTriggerTimer, contextTriggerTimer.ts:sync]`
- `guardedFile.ts`: module-level read of `fs.constants` to build `READ_FLAGS`
  `[guardedFile.ts:READ_FLAGS]`
- `hookServer.ts`: `transcriptPaths`, `contextById`, `modelById`,
  `deliveredGoalByAgent`, `deliveredIdentityByAgent`, `steersOut`, `orphans`,
  plus `setTimeout` retry/probe timers `[hookServer.ts:handle, hookServer.ts:detach, hookServer.ts:fail]`

### No side effects

- `host.ts` (declaration-only; it *declares* host effects but performs none)
  `[host.ts:OfficeHost]`
- `integrationTest.ts` (pure; its header states nothing is kept and no line is
  logged) `[integrationTest.ts:draftForTest]`
- `sealedSecrets.ts` (no filesystem, network, keychain, timer or mutable
  module state; the cipher is passed in) `[sealedSecrets.ts]`

## Verification

- Run: `npm run test:focused` (from `/Users/monish/Documents/StudioOS/app`)
- This repository has **no** `npm test` script; `test:focused` is the only test
  entry point in `package.json`.
