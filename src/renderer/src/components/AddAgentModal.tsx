import { useEffect, useLayoutEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { namedAgentId } from '@shared/tempAgent';
import { PixelPanel } from './PixelPanel';
import { PixelButton } from './PixelButton';
import { CharacterPicker } from './CharacterPicker';
import { CodexFolderCard, useCodexCard, type CodexStartAnswer } from './CodexFolderCard';
import { Icon } from './Icon';
import { ProviderLogo } from './ProviderLogo';
import { useStore, PHASE1_SIMPLE_MODE, type Agent } from '@/store/store';
import { OFFICE_CAST, DEFAULT_CHARACTER, type OfficeCharacterName } from '@/scene/office/castRoster';
import { type AccentColorName, colors } from '@/design/tokens';
import { allDepartments, type Department } from '@shared/departments';
import { allProfessionals, type Professional } from '@shared/professionals';
import { ENGINEERING_CORE_CATEGORIES } from '@shared/engineeringCore';
import { SkillPromptEditor, ExpandableChipList } from './SkillPromptEditor';
import type { HireManifest } from '@shared/hire';
import { hireQueueProgress } from '@shared/hireQueue';
import { nameAfterPick } from '@shared/pickName';
import { MCP_CATALOG } from '@shared/mcpCatalog';
import { lastSegment } from '@shared/pathName';
import {
  OSS_LOCAL_PICKS,
  OSS_PROVIDER_PICKS,
  localSlugFor,
  hasOssQuickPicks,
  OSS_BLOG_LINKS
} from '@shared/ossModels';
import {
  type AgentProvider,
  type HarnessConfig,
  AGENT_PROVIDER_PRESETS,
  buildSpawnCommand,
  tokenizeCommand,
  modelsForProvider,
  inferAgentProvider,
  providerPreset,
  isClaudeProvider
} from '@/store/config';
import { useRtl } from '@/i18n/useDirection';
import { BooCopied, WebTick, settle, useKitOn } from './season/Kit';

const ACCENTS: AccentColorName[] = ['coral', 'mint', 'sky', 'lemon', 'lilac', 'peach'];

// OSS quick-pick chip styling (ondev-c) — mirrors the model-picker chips.
const ossChip = (active: boolean, accent: AccentColorName): CSSProperties => ({
  padding: '3px 8px 1px',
  background: active ? `var(--cth-${accent}-light)` : 'var(--cth-cream-100)',
  boxShadow: active ? 'inset 0 0 0 1.5px var(--cth-ink-500)' : 'inset 0 0 0 1px var(--cth-ink-100)',
  fontFamily: 'var(--cth-font-ui)', fontSize: 12,
  color: 'var(--cth-ink-900)', cursor: 'pointer', border: 'none'
});
const ossGroupHead: CSSProperties = {
  fontFamily: 'var(--cth-font-display)', fontSize: 8, lineHeight: '12px',
  color: 'var(--cth-ink-500)', textTransform: 'uppercase', marginBottom: 4
};
const ossLink: CSSProperties = { color: 'var(--cth-ink-900)', textDecoration: 'underline', cursor: 'pointer' };

// One-click briefing templates — fill Description + Goal with a sharp, ready-to-run
// role so a user isn't staring at a blank field (item 7). The template BRIEFINGS
// stay English (they become agent prompts — see the i18n report); only the
// picker labels are translated.
const DESCRIPTION_TEMPLATES: { labelKey: string; description: string; goal: string }[] = [
  {
    labelKey: 'addAgent.templatesHint.repoJanitor.label',
    description: 'keeps the codebase tidy and healthy',
    goal: 'Continuously hunt for dead code, lint errors, flaky tests, and small safe refactors. Fix the safe ones and leave a note for anything risky. Never change behavior without flagging it.'
  },
  {
    labelKey: 'addAgent.templatesHint.docsWriter.label',
    description: 'keeps docs in sync with the code',
    goal: 'Watch for code changes that outdate the README and docs, then update them. Write for newcomers and prefer concrete examples over prose.'
  },
  {
    labelKey: 'addAgent.templatesHint.bugTriager.label',
    description: 'investigates and root-causes bugs',
    goal: 'For each reported issue: reproduce it, find the root cause, then propose a minimal fix with evidence. No fixes without a confirmed root cause.'
  },
  {
    labelKey: 'addAgent.templatesHint.researchAssistant.label',
    description: 'gathers and summarizes information',
    goal: 'Research the questions you are given across multiple sources, verify the key claims, and return a concise, cited summary.'
  },
  {
    labelKey: 'addAgent.templatesHint.releaseManager.label',
    description: 'prepares and ships releases',
    goal: 'Track what has shipped since the last release, update the changelog and version, and draft clear release notes.'
  }
];

// Phase 4: a named team, each with a sharp role — one click fills name +
// description + goal (character/color follow from the name via
// characterForName, same as typing it by hand). Names stay fixed (they key
// into castRoster); only the hint label is translated.
const TEAM_TEMPLATES: { name: string; description: string; goal: string; department: string }[] = [
  {
    name: 'Mara',
    description: 'frontend engineer — owns the renderer UI',
    goal: 'Build and refine renderer components: layout, state wiring, accessibility, and visual polish. Keep changes scoped and typecheck clean before handing off.',
    department: 'engineering'
  },
  {
    name: 'Devin',
    description: 'backend engineer — owns the main process',
    goal: 'Implement and harden main-process logic: IPC, file/git operations, process lifecycle. Favor correctness and clear error paths over speed.',
    department: 'engineering'
  },
  {
    name: 'Kai',
    description: 'QA engineer — breaks things before users do',
    goal: 'Write and run tests for new and changed behavior, hunt edge cases, and report reproducible bugs with a root cause before anyone else fixes them.',
    department: 'qa'
  },
  {
    name: 'Nina',
    description: 'docs & release writer',
    goal: 'Keep README/CHANGELOG and in-app copy in sync with shipped behavior. Write for a newcomer, prefer concrete examples over prose.',
    department: 'docs-release'
  },
  {
    name: 'Theo',
    description: 'DevOps — build, packaging, CI',
    goal: 'Keep the build, packaging, and CI pipelines green. Investigate failures to their root cause before patching around them.',
    department: 'devops'
  },
  {
    name: 'Iris',
    description: 'research & triage',
    goal: 'Investigate open questions and incoming issues, verify claims against the actual code or docs, and report a concise, cited finding.',
    department: 'research'
  }
];

// Copy-paste prompt the user hands to any AI to generate a hire manifest. It pins
// the exact JSON shape the importer accepts and ends with a fill-in section so the
// user adds their own details (item 7). Kept in sync with the HireManifest schema
// (src/shared/hire.ts) — provider allowlist is claude | codex | antigravity | cursor.
const HIRE_PROMPT = `You are designing a "hire" — a ready-to-spawn AI agent for StudioOS, an app that runs a team of CLI coding agents. Output ONE JSON object (a hire manifest) and nothing else.

Make the agent genuinely useful: give it a sharp role, a concrete standing goal, and a description that makes it behave like an expert operator of its CLI engine (Claude Code, Codex, or Antigravity/Gemini). It should know how to use the terminal, read and edit files, run and inspect commands, lean on available skills and MCP tools, keep notes in memory, and work autonomously toward its goal without hand-holding.

Return EXACTLY this shape (omit optional fields you don't need; keep the spec string verbatim):

{
  "spec": "munder-difflin/hire@1",
  "name": "Jim",
  "description": "one-line role — what this agent is for",
  "goal": "standing directive injected on every prompt — specific and outcome-oriented",
  "provider": "claude",
  "model": "claude-opus-4-8[1m]",
  "capabilities": ["code-review", "docs"],
  "isolate": false,
  "tokenCap": 2000000,
  "author": "your name"
}

Rules:
- "provider" MUST be one of: cursor | claude | codex | antigravity. "model" must be a real model id for that provider (e.g. gpt-5.6-luna-high, claude-opus-4-8[1m], gpt-5-codex, "Gemini 3.1 Pro (High)").
- Do NOT include shell commands or any flags beyond these fields.
- Make "description" + "goal" concrete enough that the agent knows exactly what to do on its first turn.

--- ADD YOUR DETAILS BELOW (the AI should use these) ---
Role / what I want this agent to do:
Preferred engine (claude / codex / antigravity), if any:
Repos, tools, style, or constraints to respect:
`;

// The Add Agent form has 11+ fields, so it's grouped into sections the user jumps
// between via a left sidebar index (one section shown at a time). Engine carries
// Command (it's the spawn command assembled from provider+model+flags); Workspace
// clusters Folder + Git isolation + Resume (all "where/how it runs"). Capabilities
// isn't a field here — it rides an imported hire manifest (the pinned banner).
type SectionKey = 'identity' | 'workspace' | 'engine' | 'briefing';
const SECTIONS: { key: SectionKey; labelKey: string; hintKey: string }[] = [
  { key: 'identity',  labelKey: 'addAgent.sections.identity.label',  hintKey: 'addAgent.sections.identity.hint' },
  { key: 'workspace', labelKey: 'addAgent.sections.workspace.label', hintKey: 'addAgent.sections.workspace.hint' },
  { key: 'engine',    labelKey: 'addAgent.sections.engine.label',    hintKey: 'addAgent.sections.engine.hint' },
  { key: 'briefing',  labelKey: 'addAgent.sections.briefing.label',  hintKey: 'addAgent.sections.briefing.hint' }
];

function basename(path: string): string {
  return lastSegment(path);
}

/** One press of spawn: what the agent is added with. A held Codex start
 *  finishes from these once allowed, never from what the fields
 *  show by then: main starts what was held. */
interface StartAttempt {
  id: string;
  ptyId: string;
  name: string;
  character: OfficeCharacterName;
  accent: AccentColorName;
  description: string;
  cwd: string;
  goal?: string;
  command: string;
  provider: AgentProvider;
  model?: string;
  isolate: boolean;
  resuming: boolean;
  resumeSessionId: string;
  /** The imported hire's per agent token budget, applied once the agent is added. */
  tokenCap?: number;
  /** A built-in or custom department id (shared/departments.ts), applied the
   *  same way as tokenCap once the agent is added — see finishStart. */
  department?: string;
  /** The professional template (shared/professionals.ts) this hire was
   *  started from, if any — its skill folders are copied into the agent
   *  once it exists, same timing as department/tokenCap. */
  professionalId?: string;
  /** Narrows professionalId's copy to just this one skill — set when this
   *  attempt came from the Skills row's "each skill is its own agent" flow;
   *  undefined (apply every skill the professional has) for a normal hire. */
  skillName?: string;
}

function uniqueId(name: string): string {
  return namedAgentId(name, Date.now().toString(36));
}

export interface AddAgentModalProps {
  onClose: () => void;
  config: HarnessConfig;
  /** Lift config changes (e.g. a project registered from this modal) back up to
   *  App so the rest of the UI — and the next time this modal opens — sees them. */
  onConfigChange?: (config: HarnessConfig) => void;
}

export function AddAgentModal({ onClose, config, onConfigChange }: AddAgentModalProps) {
  const { t: tr } = useTranslation();
  const rtl = useRtl();
  const kit = useKitOn();
  const addAgent = useStore(s => s.addAgent);
  // Deep links and file batches share one FIFO. The head alone seeds the form;
  // every item still requires an explicit spawn or skip.
  const hireQueue = useStore(s => s.hireQueue);
  const enqueuePendingHires = useStore(s => s.enqueuePendingHires);
  const finishPendingHire = useStore(s => s.finishPendingHire);
  const pendingHire = hireQueue.pending[0];
  const reviewProgress = hireQueueProgress(hireQueue);

  const knownCharacter = (c?: string): OfficeCharacterName =>
    (OFFICE_CAST.some(m => m.name === c) ? (c as OfficeCharacterName) : DEFAULT_CHARACTER);
  const knownAccent = (a?: string): AccentColorName =>
    (ACCENTS.includes(a as AccentColorName) ? (a as AccentColorName) : 'sky');
  /** The cast member a typed name refers to, if any.
   *
   *  The character tiles already set the name (clicking Meredith names the agent
   *  Meredith), but the coupling ran ONE WAY, so typing "Meredith" left the
   *  avatar on whatever was selected, in practice the Jim default. Same missing
   *  default as issue #191 from the other direction, where a manifest that omits
   *  `character` always lands on Jim.
   *
   *  Returns null on no match, and the caller leaves the avatar alone, so a
   *  deliberate pick is never overwritten by continuing to type. */
  const characterForName = (n: string): OfficeCharacterName | null => {
    const q = n.trim().toLowerCase();
    if (!q) return null;
    const hit = OFFICE_CAST.find(c => c.displayName.toLowerCase() === q || c.name === q);
    return hit ? hit.name : null;
  };
  /** The locally-built spawn command for a manifest: provider preset + model
   *  from the LOCAL config builder, with the manifest's validated flags
   *  appended. A manifest can never name the binary itself. */
  const hireCommand = (m: HireManifest): string => {
    const prov: AgentProvider = m.provider ?? inferAgentProvider(config.defaultCommand);
    const base = buildSpawnCommand(config, m.model, prov);
    return m.commandFlags?.length ? `${base} ${m.commandFlags.join(' ')}` : base;
  };

  // Default provider follows whatever the global default command is (claude
  // unless the user reconfigured it); the model only carries over for Claude.
  const initialProvider = inferAgentProvider(config.defaultCommand);
  const initialModel = isClaudeProvider(initialProvider) ? config.defaultModel : undefined;

  const [name, setName] = useState(pendingHire?.name ?? 'Jim');
  // The person chose this name (typed, imported or handed over): picking a character keeps it.
  const [nameChosen, setNameChosen] = useState(Boolean(pendingHire?.name));
  const [character, setCharacter] = useState<OfficeCharacterName>(knownCharacter(pendingHire?.character));
  const [accent, setAccent] = useState<AccentColorName>(knownAccent(pendingHire?.accent));
  const [cwd, setCwd] = useState<string>(config.registeredRepos[0] ?? '');
  // Phase 7: a one-click REPO-MAP.md for the chosen folder — not part of the
  // hire itself, just a convenience sitting where the folder is already picked.
  const [repoMapBusy, setRepoMapBusy] = useState(false);
  const [repoMapResult, setRepoMapResult] = useState<{ ok: boolean; fileCount?: number; error?: string } | null>(null);
  // Local mirror of the registered projects so one added from here shows as a
  // quick-pick immediately (the `config` prop is a snapshot taken at open time).
  const [repos, setRepos] = useState<string[]>(config.registeredRepos);
  const [provider, setProvider] = useState<AgentProvider>(pendingHire?.provider ?? initialProvider);
  const [model, setModel] = useState<string | undefined>(
    pendingHire ? pendingHire.model : initialModel
  );
  const [command, setCommand] = useState(
    pendingHire ? hireCommand(pendingHire) : buildSpawnCommand(config, initialModel, initialProvider)
  );
  const [description, setDescription] = useState(pendingHire?.description ?? 'a fresh harness');
  // Not carried by HireManifest yet (import-hire predates departments) — always
  // starts unassigned for an imported hire; the local form can still set one.
  const [department, setDepartment] = useState('');
  const [customDepartments, setCustomDepartments] = useState<Department[]>([]);
  const [newDeptOpen, setNewDeptOpen] = useState(false);
  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptAccent, setNewDeptAccent] = useState<AccentColorName>('coral');
  useEffect(() => {
    window.cth.getConfig().then((c) => setCustomDepartments(c.customDepartments ?? [])).catch(() => { /* keep empty */ });
  }, []);
  // Marketplace browsing: pick a department (or several) first, THEN see what
  // that department actually has to offer — the roles filed under it, and the
  // real skills those roles bring. Hiring stays at the ROLE level (a role's
  // whole skillset, same as before) — the skills list is informational, a
  // product listing, not a separate pick.
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  useEffect(() => {
    window.cth.getConfig().then((c) => setProfessionals(c.customProfessionals ?? [])).catch(() => { /* keep empty */ });
  }, []);
  const roster = allProfessionals(professionals);
  const [selectedDepartmentIds, setSelectedDepartmentIds] = useState<Set<string>>(new Set());
  const toggleDepartment = (id: string) => {
    setSelectedDepartmentIds((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const rosterInSelectedDepts = roster.filter((p) => p.department && selectedDepartmentIds.has(p.department));
  // Skills on offer across every role in the selected department(s) — deduped
  // by (role, skill) since two roles can each name a same-named skill folder
  // that is really two different files.
  const skillsOnOffer = rosterInSelectedDepts.flatMap((p) =>
    p.skills.map((skillName) => ({ professionalId: p.id, skillName, key: `${p.id}::${skillName}` })));
  // Roles to actually hire — multi-select, pruned to whatever is still visible
  // once the department filter changes, so a stale pick can't silently hire.
  const [selectedProfessionIds, setSelectedProfessionIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    setSelectedProfessionIds((cur) => {
      const visible = new Set(rosterInSelectedDepts.map((p) => p.id));
      const next = new Set([...cur].filter((id) => visible.has(id)));
      return next.size === cur.size ? cur : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDepartmentIds]);
  const toggleProfession = (id: string) => {
    setSelectedProfessionIds((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  // Engineering Core — the 54 skills every hire already gets automatically
  // (shared/engineeringCore.ts), shown here so a person can see (and, via the
  // same prompt editor, edit) what's already included before picking anything.
  const [engineeringCore, setEngineeringCore] = useState<{ name: string; description: string }[]>([]);
  useEffect(() => {
    window.cth.listEngineeringCoreSkills().then(setEngineeringCore).catch(() => { /* keep empty */ });
  }, []);
  const [skillEditor, setSkillEditor] = useState<{ kind: 'professional'; professionalId: string; skillName: string } | { kind: 'bundled'; skillName: string } | null>(null);
  const [hireMeta, setHireMeta] = useState<HireManifest | null>(pendingHire);

  // Picking a model rebuilds the command; the command field stays editable for
  // power users (it's the source of truth for the actual spawn).
  const pickModel = (id?: string) => {
    setModel(id);
    setCommand(buildSpawnCommand(config, id, provider));
  };
  // Switching provider resets the model to that CLI's default and rebuilds the
  // command from the provider's preset binary (so Antigravity spawns `agy` and
  // Codex spawns `codex`, not the configured `claude`). For 'custom' we keep the
  // user's typed command rather than blanking it.
  const pickProvider = (id: AgentProvider) => {
    setProvider(id);
    // Seed the model: Claude from the global defaultModel; other engines from the
    // per-engine default set in Settings → AI Engines (providerDefaultModels), else
    // the CLI default. This is what makes that Settings field live (Dwight NIT-1).
    const nextModel = isClaudeProvider(id) ? config.defaultModel : config.providerDefaultModels?.[id];
    setModel(nextModel);
    const nextPreset = providerPreset(id);
    if (!isClaudeProvider(id) && !nextPreset.resumeFlag && !nextPreset.resumeSubcommand) {
      setResumeSessionId('');
      setFolderNote(undefined);
    }
    if (id === 'custom') {
      setCommand(command.trim() || config.defaultCommand || '');
      return;
    }
    setCommand(buildSpawnCommand(config, nextModel, id));
  };
  const preset = providerPreset(provider);
  const [goal, setGoal] = useState(pendingHire?.goal ?? '');
  const [isolate, setIsolate] = useState(pendingHire?.isolate ?? false);
  // #2 — optional Claude session id to continue. When set, the spawn seeds that
  // session's transcript into the cwd's project dir and launches `--resume`.
  const [resumeSessionId, setResumeSessionId] = useState('');
  const resuming = resumeSessionId.trim().length > 0;
  // Note shown when the folder was auto-filled from the pasted session id.
  const [folderNote, setFolderNote] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  // A start main held for the folder's own Codex settings: the P8 card shows in
  // place of the error line until it is allowed or put off.
  const [held, setHeld] = useState<StartAttempt | null>(null);
  // Its card stays from Allow's press until the start answers (main ends the hold first).
  const heldCard = useCodexCard(held?.ptyId);
  // Which config section the left sidebar index is showing.
  const [section, setSection] = useState<SectionKey>('identity');
  // "Generate a hire with AI" helper — reveals a copy-paste prompt (item 7).
  const [showHirePrompt, setShowHirePrompt] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const copyHirePrompt = async () => {
    try {
      await navigator.clipboard.writeText(HIRE_PROMPT);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1500);
    } catch { /* clipboard blocked — the textarea below is selectable as a fallback */ }
  };

  // Close only the modal on Esc. Capture prevents the fullscreen terminal's
  // window-level handler from also closing the view underneath.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  // Zero-step resume: when a session id is entered, look up the cwd it originally
  // ran in (from the transcript) and pre-fill the Folder so the user doesn't have
  // to find the worktree. They can still override the folder afterwards. Runs on
  // blur so we don't hit the resolver on every keystroke.
  const resolveFolderFromSession = async () => {
    const sid = resumeSessionId.trim();
    if (!sid) { setFolderNote(undefined); return; }
    const resolved = await window.cth.resolveSessionCwd(sid);
    if (resolved) { setCwd(resolved); setFolderNote(tr('addAgent.folderFromSession', { path: resolved })); }
    else setFolderNote(undefined);
  };

  const pickFolder = async () => {
    setError(undefined);
    const res = await window.cth.chooseFolder();
    if (res.ok) setCwd(res.path);
    else if (res.error !== 'cancelled') setError(res.error);
  };

  /** Register `path` as a project (folder quick-pick) right now: dedupe-prepend,
   *  select it, persist to config, and lift the change up so it sticks. */
  const registerProject = async (path: string) => {
    const p = path.trim();
    if (!p) return;
    const next = [p, ...repos.filter((r) => r !== p)];
    setRepos(next);
    setCwd(p);
    try {
      const updated = await window.cth.updateConfig({ registeredRepos: next });
      // Main expands `~` when it persists registeredRepos, so adopt the stored
      // (absolute) list — otherwise a typed "~/dev/foo" stays literal in this
      // modal's state and rides along into the spawn.
      const stored = updated.registeredRepos ?? next;
      setRepos(stored);
      if (stored[0]) setCwd(stored[0]);
      onConfigChange?.(updated);
    } catch { /* best-effort persist */ }
  };

  /** Drop `path` from the project quick-picks.
   *
   *  Removes it from the LISTING only. The folder on disk is never touched, which
   *  is the whole point: a project you are done with should stop cluttering the
   *  picker without anything being deleted. */
  const unregisterProject = async (path: string) => {
    const next = repos.filter((r) => r !== path);
    setRepos(next);
    try {
      const updated = await window.cth.updateConfig({ registeredRepos: next });
      setRepos(updated.registeredRepos ?? next);
      onConfigChange?.(updated);
    } catch { /* best-effort persist */ }
  };

  /** Pick a brand-new folder and register it as a project in one step. */
  const addProject = async () => {
    setError(undefined);
    const res = await window.cth.chooseFolder();
    if (res.ok) await registerProject(res.path);
    else if (res.error !== 'cancelled') setError(res.error);
  };

  /** Apply an imported manifest to every form field (file import path). The
   *  command is rebuilt locally from the provider preset + validated flags — a
   *  manifest can never inject the spawn binary. Import never spawns. */
  const applyManifest = (m: HireManifest) => {
    setHireMeta(m);
    setName(m.name);
    setNameChosen(Boolean(m.name));
    // A manifest that names an agent but omits `character` should get the
    // matching avatar rather than the Jim default (issue #191).
    setCharacter(m.character ? knownCharacter(m.character) : (characterForName(m.name ?? '') ?? knownCharacter(undefined)));
    setAccent(knownAccent(m.accent));
    setProvider(m.provider ?? initialProvider);
    setModel(m.model);
    setCommand(hireCommand(m));
    setDescription(m.description ?? 'a fresh harness');
    setGoal(m.goal ?? '');
    setIsolate(m.isolate ?? false);
    setResumeSessionId('');
    setFolderNote(undefined);
    setSection('identity');
  };

  // Advancing a batch keeps this modal mounted. Re-seed every form field when
  // the queue head changes so edits made while reviewing one hire cannot leak
  // into the next.
  useLayoutEffect(() => {
    if (pendingHire) applyManifest(pendingHire);
  // applyManifest intentionally closes over the config snapshot used by this
  // open modal; queue advances do not replace that snapshot.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingHire]);

  const advanceHireReview = () => {
    const next = hireQueue.pending[1];
    // The pendingHire effect re-seeds every form field from the new queue head.
    finishPendingHire();
    if (!next) onClose();
  };

  const importHire = async () => {
    setError(undefined);
    const res = await window.cth.importHireFiles();
    if (res.manifests.length > 0) enqueuePendingHires(res.manifests);
    if (res.errors.length > 0) {
      const noun = res.errors.length === 1 ? 'file' : 'files';
      setError(`Skipped ${res.errors.length} invalid ${noun}: ${res.errors.join(' · ')}`);
    } else if (!res.ok && res.error && res.error !== 'cancelled') {
      setError(res.error);
    }
  };

  const skipHire = () => {
    if (!pendingHire) return;
    setError(undefined);
    advanceHireReview();
  };

  /** One attempt's worth of the fields that vary per spawned agent in a
   *  multi-skill hire — everything else (cwd, provider, command, character,
   *  isolate, resume...) is shared by the whole batch, taken from the form. */
  const buildAttempt = (overrides: {
    name?: string; description?: string; goal?: string; department?: string;
    professionalId?: string; skillName?: string;
  } = {}): StartAttempt => {
    const effectiveName = (overrides.name ?? name).trim();
    const id = uniqueId(effectiveName);
    return {
      id,
      ptyId: `pty-${id}`,
      name: effectiveName,
      character,
      accent,
      description: (overrides.description ?? description).trim() || 'a fresh harness',
      cwd,
      goal: (overrides.goal ?? goal ?? '').trim() || undefined,
      command: command.trim(),
      provider,
      model,
      isolate,
      resuming,
      resumeSessionId: resumeSessionId.trim(),
      tokenCap: hireMeta?.tokenCap,
      department: overrides.department ?? (department || undefined),
      professionalId: overrides.professionalId,
      skillName: overrides.skillName
    };
  };

  /** Spawns one attempt. Returns false on a hold (Codex settings) or a spawn
   *  error — the caller's batch loop stops there rather than pressing on with
   *  agents that would start out of order relative to a settings prompt still
   *  waiting on the person. */
  const startAttempt = async (attempt: StartAttempt): Promise<boolean> => {
    // Split the editable command field into argv-style pieces for node-pty.
    // Quote-aware so an agy model label like "Gemini 3.1 Pro (High)" — or any
    // auto-mode flags appended to the command — stays one argument.
    const [exe, ...args] = tokenizeCommand(attempt.command);
    const spawnRes = await window.cth.spawnPty({
      id: attempt.ptyId,
      cwd: attempt.cwd,
      command: exe,
      provider: attempt.provider,
      args,
      cols: 100,
      rows: 30,
      // When set, the main process spawns this agent in its own git worktree.
      // Forced OFF when resuming a session — `--resume` needs the real cwd's
      // transcript, not a fresh worktree with a different (empty) project dir.
      isolate: attempt.resuming ? false : attempt.isolate,
      // #2 — continue an existing Claude session in this agent's cwd.
      resumeSessionId: attempt.resuming ? attempt.resumeSessionId : undefined,
      // Provision this agent in the hive (memory + mailbox + identity/protocol).
      hive: {
        id: attempt.id,
        name: attempt.name,
        provider: attempt.provider,
        cwd: attempt.cwd,
        role: attempt.description || undefined,
        // A hire manifest may carry validated capability tags (routing hints).
        capabilities: hireMeta?.capabilities
      }
    });
    if (!spawnRes.ok) {
      // The folder's own Codex settings wait for the person's OK.
      // No agent is added, so the card shows here; its Allow finishes this press.
      if (spawnRes.codexFolders?.length) { setHeld(attempt); return false; }
      setError(spawnRes.error ?? 'spawn failed');
      return false;
    }
    await finishStart(attempt, spawnRes);
    return true;
  };

  const submit = async () => {
    setError(undefined);
    setHeld(null);
    heldCard.drop();
    // A required field can live in a section the user hasn't opened, so jump to
    // the offending section as we surface the error — the field is never hidden.
    if (!name.trim()) { setError(tr('addAgent.errName')); setSection('identity'); return; }
    if (!cwd) { setError(tr('addAgent.errFolder')); setSection('workspace'); return; }
    if (!command.trim()) { setError(tr('addAgent.errCommand')); setSection('engine'); return; }

    setBusy(true);
    // Hiring manually from the marketplace: one agent per selected ROLE, each
    // carrying that role's whole skillset (the Skills list above it is just
    // the department's product listing — browsing, not a separate pick).
    if (selectedProfessionIds.size > 0) {
      for (const prof of rosterInSelectedDepts) {
        if (!selectedProfessionIds.has(prof.id)) continue;
        setBusy(true);
        const attempt = buildAttempt({
          name: `${name.trim()} — ${prof.name}`,
          description: prof.description,
          goal: prof.goal,
          department: prof.department,
          professionalId: prof.id
        });
        const ok = await startAttempt(attempt);
        if (!ok) return; // held (Codex settings) or failed — stop the batch here
      }
      setBusy(false);
      return;
    }

    await startAttempt(buildAttempt());
  };

  /** A good start, direct or through the card's Allow: add the agent as pressed. */
  const finishStart = async (a: StartAttempt, spawnRes: CodexStartAnswer) => {
    setHeld(null);
    // #2 — the requested resume session id wasn't found anywhere; main fell back
    // to a fresh session. Don't block the spawn, but make it visible.
    if (a.resuming && spawnRes.resumeNotFound) {
      console.warn(`[add-agent] resume session "${a.resumeSessionId}" not found — started a fresh session`);
    }

    // Main expands `~` at ingestion and echoes back the absolute path it actually
    // spawned into — record THAT, so this agent's cwd matches the hive registry
    // (and survives a restart, where nothing re-expands it).
    const spawnedCwd = spawnRes.cwd || a.cwd;
    // With git isolation the agent RUNS in its own worktree, but its PROJECT is
    // still the folder the user picked. Labelling the agent with the worktree's
    // name was the visible half; the damaging half was promoting that worktree
    // into registeredRepos below, which turned the project quick-picks into a
    // list of throwaway worktrees. Mirrors the `isolate` sent to main, which is
    // forced off while resuming.
    const projectCwd = (!a.resuming && a.isolate) ? a.cwd.trim() : spawnedCwd;
    const agent: Agent = {
      id: a.id,
      name: a.name,
      character: a.character,
      accent: a.accent,
      description: a.description,
      project: basename(projectCwd),
      tmuxTarget: '',
      cwd: spawnedCwd,
      goal: a.goal,
      status: 'idle',
      action: a.resuming && spawnRes.resumeNotFound ? 'session not found — fresh start' : 'starting up',
      progress: 0,
      currentStation: 'desk',
      ptyId: a.ptyId,
      command: a.command,
      provider: a.provider,
      model: a.model,
      // Persist the resolved worktree path (set only when isolation provisioned
      // one) so a restart can re-enter this exact worktree — see restoreTeam.
      worktreePath: spawnRes.worktreePath,
      // Crush (seedDelivery:'type-into-tui') hands its hive protocol back here
      // instead of on argv; useHive types it into the TUI after boot. (ondev-b)
      seedPrompt: spawnRes.seedPrompt,
      recentTextTs: Date.now()
    };
    addAgent(agent);
    // Remember the folder for the next hire: promote it to the front of the
    // registeredRepos quick-picks (the modal's default cwd) so back-to-back
    // hires land in the same project without re-picking.
    if (projectCwd && repos[0] !== projectCwd) {
      const nextRepos = [projectCwd, ...repos.filter((r) => r !== projectCwd && r !== a.cwd)];
      try {
        const updated = await window.cth.updateConfig({ registeredRepos: nextRepos });
        onConfigChange?.(updated);
      } catch { /* best-effort */ }
    }
    // A hire manifest may carry a per agent token budget: apply it to the
    // latest agentTokenCaps map in main. Await it before advancing a batch: the
    // next hire reuses this mounted modal and must not race a stale config write.
    if (a.tokenCap) {
      try {
        const updated = await window.cth.setAgentTokenCap(a.id, a.tokenCap);
        onConfigChange?.(updated);
      } catch { /* best effort */ }
    }
    if (a.department) {
      try {
        const updated = await window.cth.setAgentDepartment(a.id, a.department);
        onConfigChange?.(updated);
      } catch { /* best effort */ }
    }
    if (a.professionalId) {
      try { await window.cth.applyProfessionalToAgent(a.id, a.professionalId, a.skillName ? [a.skillName] : undefined); } catch { /* best effort */ }
    }
    setBusy(false);
    if (pendingHire) {
      advanceHireReview();
    } else {
      onClose();
    }
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(26, 19, 32, 0.6)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        // Must sit above fullscreen terminal/file overlays (250/280) and their
        // hover popovers. The fullscreen Add Agent button uses this same modal.
        zIndex: 500
      }}
    >
      <div onClick={(e) => e.stopPropagation()} className={settle(kit)} style={{ width: 940, maxWidth: '95vw' }}>
        <PixelPanel
          variant="dialog"
          title={tr('addAgent.title')}
          style={{ padding: 16 }}
          noPadding
        >
          {/* Sectioned config with a left sidebar index. The form has 11+ fields,
              so they're grouped into 4 sections (Identity / Workspace / Engine /
              Briefing) shown one at a time; the sidebar jumps between them. The
              hire-import review banner, the error, and the footer stay pinned
              around the section pane. maxHeight keeps the dialog within the
              viewport (title bar stays pinned). */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, maxHeight: '86vh', overflowY: 'auto' }}>
            {hireMeta && (
              <div style={{
                padding: '6px 10px',
                background: 'var(--cth-lemon-light, #fdf3cf)',
                boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)',
                fontSize: 12,
                color: 'var(--cth-ink-900)',
                display: 'flex', flexDirection: 'column', gap: 2
              }}>
                <span>
                  📋 {tr('addAgent.hireImported')} <strong>{hireMeta.name}</strong>
                  {hireMeta.author ? <> · {tr('addAgent.byAuthor', { author: hireMeta.author })}</> : null}
                  {reviewProgress ? <> · {tr('addAgent.hireProgress', { current: reviewProgress.current, total: reviewProgress.total })}</> : null}
                </span>
                <span>{tr('addAgent.reviewFields')}</span>
                {hireMeta.commandFlags && hireMeta.commandFlags.length > 0 && (
                  <span style={{ display: 'flex', gap: 4, alignItems: 'baseline', flexWrap: 'wrap', marginTop: 2 }}>
                    <span style={{ fontSize: 12 }}>{tr('addAgent.hireFlags')}</span>
                    {hireMeta.commandFlags.map((f, i) => (
                      <code
                        key={`${f}-${i}`}
                        style={{
                          fontFamily: 'var(--cth-font-mono)',
                          fontSize: 12,
                          padding: '0 4px',
                          background: 'var(--cth-paprika-light, #f6d3c4)',
                          boxShadow: 'inset 0 0 0 1px var(--cth-paprika-700, #b3502e)',
                          color: 'var(--cth-ink-900)'
                        }}
                      >
                        {f}
                      </code>
                    ))}
                  </span>
                )}
                {hireMeta.skills && hireMeta.skills.length > 0 && (
                  <span style={{ display: 'flex', gap: 4, alignItems: 'baseline', flexWrap: 'wrap', marginTop: 2 }}>
                    <span style={{ fontSize: 12 }}>{tr('addAgent.hireSkills')}</span>
                    {hireMeta.skills.map((s) => (
                      <code
                        key={s}
                        style={{
                          fontFamily: 'var(--cth-font-mono)',
                          fontSize: 12,
                          padding: '0 4px',
                          background: 'var(--cth-mint-light, #d0f0e0)',
                          boxShadow: 'inset 0 0 0 1px var(--cth-mint-700, #1f7a4d)',
                          color: 'var(--cth-ink-900)'
                        }}
                      >
                        {s}
                      </code>
                    ))}
                  </span>
                )}
                {hireMeta.mcpServers && hireMeta.mcpServers.length > 0 && (() => {
                  const safe = hireMeta.mcpServers!.filter(
                    (id) => MCP_CATALOG.find((e) => e.id === id)?.tier === 'safe-readonly'
                  );
                  const consent = hireMeta.mcpServers!.filter(
                    (id) => MCP_CATALOG.find((e) => e.id === id)?.tier !== 'safe-readonly'
                  );
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 2 }}>
                      {safe.length > 0 && (
                        <span style={{ display: 'flex', gap: 4, alignItems: 'baseline', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 12 }}>{tr('addAgent.mcpSafe')}:</span>
                          {safe.map((id) => (
                            <code key={id} style={{
                              fontFamily: 'var(--cth-font-mono)', fontSize: 12, padding: '0 4px',
                              background: 'var(--cth-sky-light, #d0e8f8)',
                              boxShadow: 'inset 0 0 0 1px var(--cth-sky-700, #1f5a8a)',
                              color: 'var(--cth-ink-900)'
                            }}>{id}</code>
                          ))}
                        </span>
                      )}
                      {consent.length > 0 && (
                        <span style={{ display: 'flex', gap: 4, alignItems: 'baseline', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 12 }}>{tr('addAgent.mcpConsent')}:</span>
                          {consent.map((id) => (
                            <code key={id} style={{
                              fontFamily: 'var(--cth-font-mono)', fontSize: 12, padding: '0 4px',
                              background: 'var(--cth-paprika-light, #f6d3c4)',
                              boxShadow: 'inset 0 0 0 1px var(--cth-paprika-700, #b3502e)',
                              color: 'var(--cth-ink-900)'
                            }}>{id}</code>
                          ))}
                          <span style={{ fontSize: 11, color: 'var(--cth-ink-700)' }}>
                            {tr('addAgent.mcpEnableInSettings')}
                          </span>
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* sidebar index + the active section's fields */}
            <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
              {/* LEFT — section index. Capabilities isn't a nav item: it isn't a
                  user field, it rides the imported hire manifest (banner above). */}
              <nav style={{ width: 168, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {SECTIONS.map((s, i) => {
                  const active = section === s.key;
                  return (
                    <button
                      key={s.key}
                      onClick={() => setSection(s.key)}
                      style={{
                        textAlign: 'left', padding: '6px 9px 5px', border: 'none', cursor: 'pointer',
                        background: active ? `var(--cth-${accent}-light)` : 'var(--cth-cream-100)',
                        boxShadow: active
                          ? 'inset 0 0 0 1.5px var(--cth-ink-500)'
                          : 'inset 0 0 0 1px var(--cth-ink-100)',
                        display: 'flex', flexDirection: 'column', gap: 1
                      }}
                    >
                      <span style={{
                        fontFamily: 'var(--cth-font-display)', fontSize: 9, lineHeight: '13px',
                        color: 'var(--cth-ink-900)', textTransform: 'uppercase',
                        display: 'flex', alignItems: 'baseline', gap: 6
                      }}>
                        <span style={{ color: active ? 'var(--cth-ink-900)' : 'var(--cth-ink-500)' }}>{i + 1}</span>
                        {tr(s.labelKey)}
                      </span>
                      <span style={{ fontFamily: 'var(--cth-font-ui)', fontSize: 11, color: 'var(--cth-ink-500)' }}>
                        {tr(s.hintKey)}
                      </span>
                    </button>
                  );
                })}
              </nav>

              {/* RIGHT — the active section's fields */}
              <div style={{ flex: 1, minWidth: 0, minHeight: 260, display: 'flex', flexDirection: 'column', gap: 12 }}>
                {section === 'identity' && (
                  <>
                    <GroupRow label={tr('addAgent.team')}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {TEAM_TEMPLATES.map((m) => (
                            <button
                              key={m.name}
                              onClick={() => {
                                setName(m.name);
                                setNameChosen(true);
                                const match = characterForName(m.name);
                                if (match) setCharacter(match);
                                setDescription(m.description);
                                setGoal(m.goal);
                                setDepartment(m.department);
                              }}
                              title={m.goal}
                              style={{
                                padding: '3px 8px 1px',
                                background: name === m.name ? `var(--cth-${accent}-light)` : 'var(--cth-cream-100)',
                                boxShadow: name === m.name
                                  ? 'inset 0 0 0 1.5px var(--cth-ink-500)'
                                  : 'inset 0 0 0 1px var(--cth-ink-100)',
                                fontFamily: 'var(--cth-font-ui)', fontSize: 12,
                                color: 'var(--cth-ink-900)', cursor: 'pointer', border: 'none'
                              }}
                            >
                              {m.name}
                            </button>
                          ))}
                        </div>
                        <span style={{ fontSize: 11, color: 'var(--cth-ink-500)', lineHeight: '15px' }}>
                          {tr('addAgent.teamHint')}
                        </span>
                      </div>
                    </GroupRow>

                    <Row label={tr('addAgent.name')}>
                      <input
                        value={name}
                        onChange={(e) => {
                          const next = e.target.value;
                          setName(next);
                          setNameChosen(true);
                          const match = characterForName(next);
                          if (match) setCharacter(match);
                        }}
                        placeholder={tr('addAgent.namePlaceholder')}
                        style={inputStyle}
                      />
                    </Row>

                    <GroupRow label={tr('addAgent.departments')}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {allDepartments(customDepartments).map((d) => {
                            const hex = `#${d.color.toString(16).padStart(6, '0')}`;
                            const sel = selectedDepartmentIds.has(d.id);
                            return (
                              <button
                                key={d.id}
                                onClick={() => toggleDepartment(d.id)}
                                style={{
                                  padding: '3px 8px 1px',
                                  background: sel ? `${hex}33` : 'var(--cth-cream-100)',
                                  boxShadow: sel ? `inset 0 0 0 1.5px ${hex}` : 'inset 0 0 0 1px var(--cth-ink-100)',
                                  fontFamily: 'var(--cth-font-ui)', fontSize: 12,
                                  color: 'var(--cth-ink-900)', cursor: 'pointer', border: 'none',
                                  display: 'inline-flex', alignItems: 'center', gap: 5
                                }}
                              >
                                <span style={{ width: 8, height: 8, borderRadius: 2, background: hex, flexShrink: 0 }} />
                                {d.name}
                              </button>
                            );
                          })}
                        </div>
                        <span style={{ fontSize: 11, color: 'var(--cth-ink-500)', lineHeight: '15px' }}>
                          {tr('addAgent.departmentsHint')}
                        </span>
                      </div>
                    </GroupRow>

                    {selectedDepartmentIds.size > 0 && (
                      <>
                        {skillsOnOffer.length > 0 && (
                          <GroupRow label={tr('addAgent.skillsOnOffer')}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              <ExpandableChipList
                                items={skillsOnOffer.map((s) => s.key)}
                                renderLabel={(key) => skillsOnOffer.find((s) => s.key === key)?.skillName ?? key}
                                onPick={(key) => {
                                  const s = skillsOnOffer.find((x) => x.key === key);
                                  if (s) setSkillEditor({ kind: 'professional', professionalId: s.professionalId, skillName: s.skillName });
                                }}
                                title={() => tr('professionals.viewPrompt')}
                              />
                              <span style={{ fontSize: 11, color: 'var(--cth-ink-500)', lineHeight: '15px' }}>
                                {tr('addAgent.skillsOnOfferHint')}
                              </span>
                            </div>
                          </GroupRow>
                        )}

                        <GroupRow label={tr('addAgent.roles')}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {rosterInSelectedDepts.length === 0 ? (
                              <span style={{ fontSize: 12, color: 'var(--cth-ink-500)' }}>{tr('addAgent.rolesNone')}</span>
                            ) : (
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                {rosterInSelectedDepts.map((p) => {
                                  const sel = selectedProfessionIds.has(p.id);
                                  return (
                                    <button
                                      key={p.id}
                                      title={p.goal}
                                      onClick={() => toggleProfession(p.id)}
                                      style={{
                                        padding: '3px 8px 1px',
                                        background: sel ? 'var(--cth-coral-light)' : 'var(--cth-cream-100)',
                                        boxShadow: sel ? 'inset 0 0 0 1.5px var(--cth-coral)' : 'inset 0 0 0 1px var(--cth-ink-100)',
                                        fontFamily: 'var(--cth-font-ui)', fontSize: 12,
                                        color: 'var(--cth-ink-900)', cursor: 'pointer', border: 'none'
                                      }}
                                    >
                                      {p.name}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            <span style={{ fontSize: 11, color: 'var(--cth-ink-500)', lineHeight: '15px' }}>
                              {selectedProfessionIds.size > 0
                                ? tr('addAgent.rolesHireCount', { count: selectedProfessionIds.size })
                                : tr('addAgent.rolesHint')}
                            </span>
                          </div>
                        </GroupRow>
                      </>
                    )}

                    <GroupRow label={tr('addAgent.engineeringCore')}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {ENGINEERING_CORE_CATEGORIES.map((cat) => (
                          <div key={cat.label}>
                            <div style={{ fontSize: 10.5, fontFamily: 'var(--cth-font-display)', letterSpacing: 0.4, textTransform: 'uppercase', color: 'var(--cth-ink-500)', marginBottom: 3 }}>
                              {cat.label}
                            </div>
                            <ExpandableChipList
                              items={cat.skills}
                              onPick={(skillName) => setSkillEditor({ kind: 'bundled', skillName })}
                              title={(skillName) => engineeringCore.find((s) => s.name === skillName)?.description || tr('professionals.viewPrompt')}
                            />
                          </div>
                        ))}
                        <span style={{ fontSize: 11, color: 'var(--cth-ink-500)', lineHeight: '15px' }}>
                          {tr('addAgent.engineeringCoreHint')}
                        </span>
                      </div>
                    </GroupRow>

                    <GroupRow label={tr('addAgent.department')}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {allDepartments(customDepartments).map((d) => {
                            const hex = `#${d.color.toString(16).padStart(6, '0')}`;
                            const sel = department === d.id;
                            return (
                              <button
                                key={d.id}
                                onClick={() => setDepartment(d.id)}
                                style={{
                                  padding: '3px 8px 1px',
                                  background: sel ? `${hex}33` : 'var(--cth-cream-100)',
                                  boxShadow: sel ? `inset 0 0 0 1.5px ${hex}` : 'inset 0 0 0 1px var(--cth-ink-100)',
                                  fontFamily: 'var(--cth-font-ui)', fontSize: 12,
                                  color: 'var(--cth-ink-900)', cursor: 'pointer', border: 'none',
                                  display: 'inline-flex', alignItems: 'center', gap: 5
                                }}
                              >
                                <span style={{ width: 8, height: 8, borderRadius: 2, background: hex, flexShrink: 0 }} />
                                {d.name}
                              </button>
                            );
                          })}
                          <button
                            onClick={() => setNewDeptOpen((v) => !v)}
                            style={{
                              padding: '3px 8px 1px', background: 'var(--cth-cream-100)',
                              boxShadow: 'inset 0 0 0 1px dashed var(--cth-ink-300)', border: 'none',
                              fontFamily: 'var(--cth-font-ui)', fontSize: 12, color: 'var(--cth-ink-500)', cursor: 'pointer'
                            }}
                          >
                            + {tr('addAgent.newDepartment')}…
                          </button>
                        </div>
                        {newDeptOpen && (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            <input
                              value={newDeptName}
                              onChange={(e) => setNewDeptName(e.target.value)}
                              placeholder={tr('addAgent.newDepartmentPlaceholder')}
                              style={{ ...inputStyle, width: 160 }}
                            />
                            <div style={{ display: 'flex', gap: 4 }}>
                              {ACCENTS.map((a) => (
                                <button
                                  key={a}
                                  onClick={() => setNewDeptAccent(a)}
                                  style={{
                                    width: 20, height: 20, borderRadius: 5,
                                    background: `var(--cth-${a})`,
                                    boxShadow: newDeptAccent === a ? 'inset 0 0 0 2px var(--cth-ink-900)' : 'inset 0 0 0 1px var(--cth-ink-100)',
                                    border: 'none', cursor: 'pointer'
                                  }}
                                />
                              ))}
                            </div>
                            <PixelButton
                              variant="secondary" size="sm"
                              onClick={async () => {
                                const name = newDeptName.trim();
                                if (!name) return;
                                const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
                                if (!id) return;
                                try {
                                  const updated = await window.cth.upsertCustomDepartment({ id, name, color: colors.accent[newDeptAccent] });
                                  setCustomDepartments(updated.customDepartments ?? []);
                                  setDepartment(id);
                                  setNewDeptName('');
                                  setNewDeptOpen(false);
                                } catch { /* best effort — leave the form open to retry */ }
                              }}
                            >
                              {tr('addAgent.addDepartment')}
                            </PixelButton>
                          </div>
                        )}
                      </div>
                    </GroupRow>

                    <Row label={tr('addAgent.character')}>
                      <CharacterPicker
                        value={character}
                        accent={accent}
                        scale={2}
                        onPick={(c, displayName) => { setCharacter(c); setName((cur) => nameAfterPick(cur, nameChosen, displayName)); }}
                      />
                    </Row>

                    <Row label={tr('addAgent.color')}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {ACCENTS.map(a => (
                          <button
                            key={a}
                            onClick={() => setAccent(a)}
                            style={{
                              width: 32, height: 32,
                              background: `var(--cth-${a})`,
                              boxShadow: accent === a
                                ? 'inset 0 0 0 1.5px var(--cth-ink-500), 0 0 0 2px var(--cth-ink-900)'
                                : 'inset 0 0 0 1px var(--cth-ink-300)',
                              cursor: 'pointer',
                              border: 'none'
                            }}
                            aria-label={a}
                          />
                        ))}
                      </div>
                    </Row>
                  </>
                )}

                {section === 'workspace' && (
                  <>
                    <Row label={tr('addAgent.project')}>
                      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                        <span style={{ fontSize: 12, color: 'var(--cth-ink-500)' }}>
                          {repos.length > 0 ? tr('addAgent.pickProject') : tr('addAgent.noProjects')}
                        </span>
                        <button
                          onClick={addProject}
                          title={tr('addAgent.addProjectTitle')}
                          style={{
                            flexShrink: 0, padding: '2px 8px 1px', border: 'none', cursor: 'pointer',
                            background: 'var(--cth-cream-200)', boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)',
                            fontFamily: 'var(--cth-font-ui)', fontSize: 12, color: 'var(--cth-ink-900)',
                            display: 'inline-flex', alignItems: 'center', gap: 4
                          }}
                        >
                          <Icon name="plus" /> {tr('addAgent.addProject')}
                        </button>
                      </div>
                      {repos.length > 0 && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                          {repos.map((r) => (
                            /* Two buttons per chip: pick the project, or drop it
                               from this list. Nested in a span rather than one
                               button so the remove control is not a button inside
                               a button. */
                            <span
                              key={r}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'stretch',
                                background: cwd === r ? `var(--cth-${accent}-light)` : 'var(--cth-cream-100)',
                                boxShadow: cwd === r
                                  ? 'inset 0 0 0 1.5px var(--cth-ink-500)'
                                  : 'inset 0 0 0 1px var(--cth-ink-100)'
                              }}
                            >
                              <button
                                onClick={() => setCwd(r)}
                                title={r}
                                style={{
                                  padding: '3px 4px 1px 8px',
                                  background: 'transparent',
                                  fontFamily: 'var(--cth-font-ui)',
                                  fontSize: 12,
                                  cursor: 'pointer',
                                  border: 'none'
                                }}
                              >
                                {basename(r)}
                              </button>
                              <button
                                onClick={() => unregisterProject(r)}
                                title={`Remove ${basename(r)} from this list. The folder itself is left alone.`}
                                aria-label={`Remove ${basename(r)} from the project list`}
                                style={{
                                  padding: '3px 6px 1px 2px',
                                  background: 'transparent',
                                  fontFamily: 'var(--cth-font-ui)',
                                  fontSize: 12,
                                  lineHeight: 1,
                                  color: 'var(--cth-ink-500)',
                                  cursor: 'pointer',
                                  border: 'none'
                                }}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input
                          value={cwd}
                          onChange={(e) => setCwd(e.target.value)}
                          placeholder={tr('addAgent.projectPlaceholder')}
                          style={{ ...inputStyle, flex: 1, fontFamily: 'var(--cth-font-mono)', fontSize: 13 }}
                        />
                        <PixelButton variant="secondary" size="md" onClick={pickFolder}>
                          <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                            <Icon name="folder" /> {tr('addAgent.pick')}
                          </span>
                        </PixelButton>
                      </div>
                      {cwd.trim() && !repos.includes(cwd.trim()) && (
                        <button
                          onClick={() => registerProject(cwd)}
                          title={tr('addAgent.saveAsProjectTitle')}
                          style={{
                            alignSelf: 'flex-start', marginTop: 2,
                            padding: '2px 8px 1px', border: 'none', cursor: 'pointer',
                            background: 'var(--cth-mint-light)', boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)',
                            fontFamily: 'var(--cth-font-ui)', fontSize: 12, color: 'var(--cth-ink-900)',
                            display: 'inline-flex', alignItems: 'center', gap: 4
                          }}
                        >
                          <Icon name="plus" /> {tr('addAgent.saveAsProject')}
                        </button>
                      )}
                    </Row>

                    {cwd.trim() && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <PixelButton
                          variant="secondary" size="sm"
                          disabled={repoMapBusy}
                          onClick={async () => {
                            setRepoMapBusy(true);
                            setRepoMapResult(null);
                            try {
                              const r = await window.cth.generateRepoMap(cwd.trim());
                              setRepoMapResult(r);
                            } finally {
                              setRepoMapBusy(false);
                            }
                          }}
                        >
                          {repoMapBusy ? tr('addAgent.repoMapGenerating') : tr('addAgent.repoMapGenerate')}
                        </PixelButton>
                        {repoMapResult && (
                          <span style={{ fontSize: 12, color: repoMapResult.ok ? 'var(--cth-ink-500)' : 'var(--cth-coral)' }}>
                            {repoMapResult.ok
                              ? tr('addAgent.repoMapDone', { count: repoMapResult.fileCount ?? 0 })
                              : (repoMapResult.error ?? tr('addAgent.repoMapFailed'))}
                          </span>
                        )}
                      </div>
                    )}

                    <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: resuming ? 'not-allowed' : 'pointer', opacity: resuming ? 0.5 : 1 }}>
                      <WebTick on={resuming ? false : isolate}>
                      <input
                        type="checkbox"
                        checked={resuming ? false : isolate}
                        disabled={resuming}
                        onChange={(e) => setIsolate(e.target.checked)}
                        style={{ width: 16, height: 16, cursor: resuming ? 'not-allowed' : 'pointer' }}
                      />
                      </WebTick>
                      <span style={{ fontFamily: 'var(--cth-font-ui)', fontSize: 13, color: 'var(--cth-ink-900)' }}>
                        {tr('addAgent.gitIsolation')}
                      </span>
                    </label>

                    <Row label={tr('addAgent.resumeSession')}>
                      <input
                        value={resumeSessionId}
                        onChange={(e) => { setResumeSessionId(e.target.value); setFolderNote(undefined); }}
                        onBlur={resolveFolderFromSession}
                        placeholder={tr('addAgent.resumePlaceholder')}
                        style={{ ...inputStyle, fontFamily: 'var(--cth-font-mono)', fontSize: 13 }}
                      />
                      {folderNote && (
                        <span style={{ fontFamily: 'var(--cth-font-ui)', fontSize: 12, color: 'var(--cth-mint, var(--cth-ink-700))' }}>
                          {folderNote}
                        </span>
                      )}
                      {resuming && (
                        <span style={{ fontFamily: 'var(--cth-font-ui)', fontSize: 12, color: 'var(--cth-ink-700)' }}>
                          {tr('addAgent.resumeNote')}
                        </span>
                      )}
                    </Row>
                  </>
                )}

                {section === 'engine' && (
                  <>
                    <Row label={tr('addAgent.provider')}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {AGENT_PROVIDER_PRESETS.map((p) => {
                          const active = provider === p.id;
                          return (
                            <button
                              key={p.id}
                              onClick={() => pickProvider(p.id)}
                              title={
                                p.id === 'antigravity'
                                  ? tr('addAgent.providerAntigravity')
                                  : p.id === 'codex'
                                    ? tr('addAgent.providerCodex')
                                    : p.id === 'custom'
                                      ? tr('addAgent.providerCustom')
                                      : p.label
                              }
                              style={{
                                padding: '3px 8px 1px',
                                background: active ? `var(--cth-${accent}-light)` : 'var(--cth-cream-100)',
                                boxShadow: active
                                  ? 'inset 0 0 0 1.5px var(--cth-ink-500)'
                                  : 'inset 0 0 0 1px var(--cth-ink-100)',
                                fontFamily: 'var(--cth-font-ui)', fontSize: 12,
                                color: 'var(--cth-ink-900)', cursor: 'pointer', border: 'none',
                                display: 'inline-flex', alignItems: 'center', gap: 6
                              }}
                            >
                              <ProviderLogo provider={p.id} size={14} />
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    </Row>

                    {preset.supportsModel && <Row label={tr('addAgent.model')}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {(() => {
                          // An imported hire may name a model newer than this picker's
                          // hardcoded list (e.g. claude-fable-5). Surface it as a real,
                          // selected card instead of leaving the picker looking unset —
                          // the command field already carries it either way.
                          const known = modelsForProvider(provider);
                          return model && !known.some((m) => m.id === model)
                            ? [...known, { id: model, label: tr('addAgent.fromHire', { model }) }]
                            : known;
                        })().map((m) => {
                          const active = (model ?? '') === (m.id ?? '');
                          return (
                            <button
                              key={m.label}
                              onClick={() => pickModel(m.id)}
                              title={m.id ?? tr('addAgent.cliDefaultModel')}
                              style={{
                                padding: '3px 8px 1px',
                                background: active ? `var(--cth-${accent}-light)` : 'var(--cth-cream-100)',
                                boxShadow: active
                                  ? 'inset 0 0 0 1.5px var(--cth-ink-500)'
                                  : 'inset 0 0 0 1px var(--cth-ink-100)',
                                fontFamily: 'var(--cth-font-ui)', fontSize: 12,
                                color: 'var(--cth-ink-900)', cursor: 'pointer', border: 'none'
                              }}
                            >
                              {m.label}
                            </button>
                          );
                        })}
                      </div>
                    </Row>}

                    {/* OSS-model quick-picks (ondev-c) — local + third-party-provider
                        shortlists from the verified catalog. Clicking sets the
                        engine-correct slug (OpenCode `local/<tag>`, Crush/pi
                        `ollama/<tag>`; provider slugs are identical across engines)
                        and rebuilds the command. */}
                    {hasOssQuickPicks(provider) && (
                      <Row label={tr('addAgent.ossModels')}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div>
                            <div style={ossGroupHead}>{tr('addAgent.ossLocal')}</div>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {OSS_LOCAL_PICKS.map((p) => {
                                const slug = localSlugFor(provider, p.tag);
                                const active = (model ?? '') === slug;
                                return (
                                  <button
                                    key={p.tag}
                                    onClick={() => pickModel(slug)}
                                    title={tr('addAgent.ossLocalTitle', { slug, ram: p.minRam, tag: p.tag })}
                                    style={ossChip(active, accent)}
                                  >
                                    {p.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          <div>
                            <div style={ossGroupHead}>{tr('addAgent.ossByok')}</div>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {OSS_PROVIDER_PICKS.map((p) => {
                                const active = (model ?? '') === p.slug;
                                return (
                                  <button
                                    key={p.slug}
                                    onClick={() => pickModel(p.slug)}
                                    title={tr('addAgent.ossByokTitle', { slug: p.slug, keyEnv: p.keyEnv })}
                                    style={ossChip(active, accent)}
                                  >
                                    {p.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </Row>
                    )}

                    {(provider === 'opencode' || provider === 'crush' || provider === 'pi' || provider === 'qwen') && (
                      <div style={{ fontSize: 12, color: 'var(--cth-ink-500)', lineHeight: '16px', margin: '2px 0 6px' }}>
                        {tr('addAgent.byokNote')}
                        {' '}
                        <a
                          href={OSS_BLOG_LINKS.openModels}
                          onClick={(e) => { e.preventDefault(); void window.cth.openExternal(OSS_BLOG_LINKS.openModels); }}
                          style={ossLink}
                        >{tr('addAgent.runOnOpenModels')}</a>
                        {' '}
                        <a
                          href={OSS_BLOG_LINKS.macMini}
                          onClick={(e) => { e.preventDefault(); void window.cth.openExternal(OSS_BLOG_LINKS.macMini); }}
                          style={ossLink}
                        >{tr('addAgent.setUpMacMini')}</a>.
                      </div>
                    )}

                    <Row label={config.autoMode && preset.autoFlag ? tr('addAgent.commandAuto') : tr('addAgent.command')}>
                      <input
                        value={command}
                        onChange={(e) => setCommand(e.target.value)}
                        placeholder={
                          provider === 'antigravity'
                            ? 'agy'
                            : provider === 'codex'
                              ? 'codex'
                              : provider === 'custom'
                                ? 'your-agent-cli'
                                : 'claude'
                        }
                        style={{ ...inputStyle, fontFamily: 'var(--cth-font-mono)' }}
                      />
                    </Row>
                  </>
                )}

                {section === 'briefing' && (
                  <>
                    <Row label={tr('addAgent.templates')}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {DESCRIPTION_TEMPLATES.map((t) => (
                          <button
                            key={t.labelKey}
                            onClick={() => { setDescription(t.description); setGoal(t.goal); }}
                            title={t.goal}
                            style={{
                              padding: '3px 8px 1px',
                              background: 'var(--cth-cream-100)',
                              boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)',
                              fontFamily: 'var(--cth-font-ui)', fontSize: 12,
                              color: 'var(--cth-ink-900)', cursor: 'pointer', border: 'none'
                            }}
                          >
                            {tr(t.labelKey)}
                          </button>
                        ))}
                      </div>
                    </Row>

                    <Row label={tr('addAgent.description')}>
                      <input
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder={tr('addAgent.descriptionPlaceholder')}
                        style={inputStyle}
                      />
                    </Row>

                    <Row label={tr('addAgent.goal')}>
                      <textarea
                        dir={rtl ? 'auto' : undefined}
                        value={goal}
                        onChange={(e) => setGoal(e.target.value)}
                        placeholder={tr('addAgent.goalPlaceholder')}
                        rows={2}
                        style={{ ...inputStyle, fontFamily: 'var(--cth-font-ui)', resize: 'none' }}
                      />
                    </Row>
                  </>
                )}
              </div>
            </div>

            {/* A held Codex start asks here, in place of the error line. */}
            {held && heldCard.state && (
              <CodexFolderCard
                ptyId={held.ptyId}
                agentName={held.name}
                state={heldCard.state}
                placement="dialog"
                onAllow={() => { heldCard.keep(); setBusy(true); }}
                onStarted={(res) => { heldCard.drop(); void finishStart(held, res); }}
                onRefused={() => setBusy(false)}
                onNotNow={() => { heldCard.drop(); setHeld(null); }}
              />
            )}

            {error && (
              <div style={{
                padding: '6px 10px',
                background: 'var(--cth-coral-light)',
                boxShadow: 'inset 0 0 0 1px var(--cth-coral)',
                fontSize: 13,
                color: 'var(--cth-ink-900)'
              }}>
                {error}
              </div>
            )}

            {/* Import-hire explainer + AI prompt generator (item 7) — Phase 1
                trim: the local form is the only hire path, so this manifest/
                deep-link surface is hidden, not deleted (flip PHASE1_SIMPLE_MODE). */}
            {!PHASE1_SIMPLE_MODE && (
              <div style={{
                padding: '8px 10px',
                background: 'var(--cth-cream-100)',
                boxShadow: 'inset 0 0 0 1px var(--cth-ink-300)',
                display: 'flex', flexDirection: 'column', gap: 6
              }}>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, color: 'var(--cth-ink-700)', lineHeight: '17px' }}>
                    {tr('addAgent.importHireDesc')}
                  </span>
                  <button
                    onClick={() => setShowHirePrompt((v) => !v)}
                    style={{
                      flexShrink: 0,
                      padding: '2px 8px 1px', border: 'none', cursor: 'pointer',
                      background: showHirePrompt ? 'var(--cth-lemon-light)' : 'var(--cth-cream-200)',
                      boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)',
                      fontFamily: 'var(--cth-font-ui)', fontSize: 12, color: 'var(--cth-ink-900)'
                    }}
                  >
                    {showHirePrompt ? tr('addAgent.hideAIPrompt') : tr('addAgent.generateWithAI')}
                  </button>
                </div>
                {showHirePrompt && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--cth-ink-500)', lineHeight: '16px' }}>
                      {tr('addAgent.aiPromptHint')}
                    </span>
                    <textarea
                      readOnly
                      value={HIRE_PROMPT}
                      onFocus={(e) => e.currentTarget.select()}
                      rows={10}
                      style={{
                        ...inputStyle,
                        width: '100%',
                        fontFamily: 'var(--cth-font-mono)', fontSize: 12, lineHeight: '16px',
                        resize: 'vertical', background: 'var(--cth-paper-100)'
                      }}
                    />
                    <div>
                      <PixelButton variant="secondary" size="sm" onClick={copyHirePrompt} style={{ position: 'relative', isolation: 'isolate' }}>
                        {copiedPrompt ? tr('addAgent.copied') : tr('addAgent.copyPrompt')}
                        {copiedPrompt && <BooCopied />}
                      </PixelButton>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
              {!PHASE1_SIMPLE_MODE && (
                <PixelButton
                  variant="secondary"
                  size="md"
                  onClick={importHire}
                  disabled={busy}
                  title={tr('addAgent.importHireBtnTitle')}
                >
                  {tr('addAgent.importHireBtn')}
                </PixelButton>
              )}
              <div style={{ flex: 1 }} />
              {!PHASE1_SIMPLE_MODE && pendingHire && (
                <PixelButton variant="secondary" size="md" onClick={skipHire} disabled={busy}>{tr('addAgent.skipHire')}</PixelButton>
              )}
              <PixelButton variant="ghost" size="md" onClick={onClose} disabled={busy}>{tr('common.cancel')}</PixelButton>
              <PixelButton variant="primary" size="md" onClick={submit} disabled={busy}>
                {busy
                  ? tr('addAgent.spawning')
                  : selectedProfessionIds.size > 1
                    ? tr('addAgent.spawnMany', { count: selectedProfessionIds.size })
                    : tr('addAgent.spawn')}
              </PixelButton>
            </div>
          </div>
        </PixelPanel>
      </div>
      {skillEditor && (
        skillEditor.kind === 'professional' ? (
          <SkillPromptEditor
            title={`${skillEditor.professionalId} / ${skillEditor.skillName} / SKILL.md`}
            onClose={() => setSkillEditor(null)}
            read={() => window.cth.readProfessionalSkillContent(skillEditor.professionalId, skillEditor.skillName)}
            write={(content) => window.cth.writeProfessionalSkillContent(skillEditor.professionalId, skillEditor.skillName, content)}
          />
        ) : (
          <SkillPromptEditor
            title={`${skillEditor.skillName} / SKILL.md`}
            onClose={() => setSkillEditor(null)}
            read={() => window.cth.readBundledSkillContent(skillEditor.skillName)}
            write={(content) => window.cth.writeBundledSkillContent(skillEditor.skillName, content)}
          />
        )
      )}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '6px 8px 4px',
  background: 'var(--cth-paper-100)',
  border: 'none',
  boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)',
  fontFamily: 'var(--cth-font-ui)',
  fontSize: 16,
  color: 'var(--cth-ink-900)',
  outline: 'none'
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{
        fontFamily: 'var(--cth-font-display)',
        fontSize: 8, lineHeight: '12px',
        color: 'var(--cth-ink-700)',
        textTransform: 'uppercase'
      }}>{label}</span>
      {children}
    </label>
  );
}

/** Same look as Row, a plain `<div>` instead of a `<label>`. A `<label>`
 *  wrapping ONE form control is the convenience Row is for (click the
 *  caption, focus the input) — but wrapping a ROW OF BUTTONS in one instead
 *  broke their accessible names: Chromium's accname algorithm folds the
 *  label's computed name from its whole subtree, and absorbs the FIRST
 *  button's text into that computed name instead of exposing the button as
 *  its own separately-named control. Confirmed live and reproducibly on two
 *  separate button rows (Team roster's first chip, Department's first chip)
 *  — not a one-off, and not an accessibility-tooling artifact as an earlier
 *  verification pass assumed. Use this for any Row whose content is a list
 *  of buttons, never plain `<label>`. */
function GroupRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{
        fontFamily: 'var(--cth-font-display)',
        fontSize: 8, lineHeight: '12px',
        color: 'var(--cth-ink-700)',
        textTransform: 'uppercase'
      }}>{label}</span>
      {children}
    </div>
  );
}
