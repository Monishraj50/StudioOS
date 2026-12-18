import { useCallback, useEffect, useRef, useState } from 'react';
import { namedAgentId } from '@shared/tempAgent';
import { slugRoleId, type HireRequest } from '@shared/hireRequest';
import { isLightRole, LIGHT_ROLE_MODEL } from '@shared/lightRoleModel';
import { isBuiltinProfessional } from '@shared/professionals';
import { useStore, type Agent } from '@/store/store';
import { DEFAULT_CHARACTER, OFFICE_CAST } from '@/scene/office/castRoster';
import {
  buildSpawnCommand, tokenizeCommand, inferAgentProvider, isClaudeProvider, providerPreset,
  type AgentProvider, type HarnessConfig
} from '@/store/config';
import { PixelPanel } from './PixelPanel';
import { PixelButton } from './PixelButton';
import { HireEnginePicker, type HireEngine } from './HireEnginePicker';
import { hireQueue, usePendingHires, useShownHire } from '@/store/hireQueue';

/** The engine a hire starts with: Settings' hire default, else the app default. */
function defaultEngine(cfg: HarnessConfig): HireEngine {
  const provider = (cfg.hireDefaultProvider as AgentProvider | undefined) ?? inferAgentProvider(cfg.defaultCommand);
  const model = cfg.hireDefaultModel || (isClaudeProvider(provider) ? cfg.defaultModel : cfg.providerDefaultModels?.[provider]) || undefined;
  return { provider, model };
}

/** Add Michael's approved hire to the floor as a LASTING agent: spawn it, put it in
 *  the store (so it shows in Agents until the person deletes it), install/apply
 *  its role skills. Mirrors AddAgentModal's start path. */
async function hireLasting(req: HireRequest, engine: HireEngine, cfg: HarnessConfig): Promise<{ agentId: string; agentName: string; engineLabel: string }> {
  let professionalId = req.professionalId;
  if (req.kind === 'new-role') {
    // No marketplace role fits: create one from Michael's description (the person approved it).
    professionalId = slugRoleId(req.roleName);
    await window.cth.upsertCustomProfessional({
      id: professionalId, name: req.roleName, description: req.roleDescription,
      goal: req.roleGoal ?? req.roleDescription, skills: []
    });
  }
  const cwd = req.cwd || cfg.registeredRepos[0] || cfg.harnessHome || '';
  if (!cwd) throw new Error('no project folder to work in');
  const name = req.name.trim() || req.roleName;
  const id = namedAgentId(name, Date.now().toString(36));
  const ptyId = `pty-${id}`;
  // Token plan C1: light roles (QA, docs, sound) start on Haiku, but only when the engine is still the hire
  // default, so a model the person picked in the popup always wins.
  const dflt = defaultEngine(cfg);
  const model = isClaudeProvider(engine.provider) && engine.provider === dflt.provider && engine.model === dflt.model
    && isLightRole(req.roleName, req.name) ? LIGHT_ROLE_MODEL : engine.model;
  const command = buildSpawnCommand(cfg, model, engine.provider);
  const [exe, ...args] = tokenizeCommand(command);
  const res = await window.cth.spawnPty({
    id: ptyId, cwd, command: exe, provider: engine.provider, args, cols: 100, rows: 30, isolate: false,
    hive: { id, name, provider: engine.provider, cwd, role: req.roleDescription }
  });
  if (!res.ok) {
    // The hive row is made before the terminal starts, so a failed start would leave a ghost agent behind, and each
    // retry another one. Take it off the roster.
    try { await window.cth.hiveSetArchived(id, true); } catch { /* best effort */ }
    throw new Error(res.codexFolders?.length ? 'Codex needs folder approval: hire it from Add Agent instead' : (res.error ?? 'spawn failed'));
  }
  const lower = name.toLowerCase();
  const cast = OFFICE_CAST.find((c) => c.displayName.toLowerCase() === lower || c.name === lower)
    ?? randomCharacter(useStore.getState().agents.map((a) => a.character));
  const spawnedCwd = res.cwd || cwd;
  const agent: Agent = {
    id, name, character: cast?.name ?? DEFAULT_CHARACTER, accent: 'coral', description: req.roleDescription,
    project: spawnedCwd.split('/').filter(Boolean).pop() ?? '', tmuxTarget: '', cwd: spawnedCwd, goal: req.roleGoal,
    status: 'idle', action: 'starting up', progress: 0, currentStation: 'desk', ptyId, command, provider: engine.provider,
    model, worktreePath: res.worktreePath, seedPrompt: res.seedPrompt, recentTextTs: Date.now()
  };
  useStore.getState().addAgent(agent);
  try {
    if (professionalId) {
      if (!isBuiltinProfessional(professionalId) && req.kind === 'role') await window.cth.installFromProfessionalCatalog([professionalId]);
      await window.cth.applyProfessionalToAgent(id, professionalId, undefined);
    }
  } catch { /* skills are best effort, the agent is already hired */ }
  return { agentId: id, agentName: name, engineLabel: `${providerPreset(engine.provider).label}${model ? ` (${model})` : ''}` };
}

/** A random look for a new hire: never Michael's, and one nobody on the floor wears yet while any is left. */
function randomCharacter(taken: string[]) {
  const pool = OFFICE_CAST.filter((c) => c.name !== 'michael');
  const fresh = pool.filter((c) => !taken.includes(c.name));
  const from = fresh.length ? fresh : pool;
  return from[Math.floor(Math.random() * from.length)];
}

/** Shows "Michael wants to hire ..." for each pending hire request, one at a time.
 *  In auto mode (Settings) it hires straight away with the default engine. */
export function HireRequestHost({ godName = 'Michael' }: { godName?: string }) {
  const queue = usePendingHires();
  const shownReq = useShownHire();
  const [cfg, setCfg] = useState<HarnessConfig | null>(null);
  const [engine, setEngine] = useState<HireEngine | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const seen = useRef(new Set<string>());
  // Auto mode: each request is tried once. The effect below also depends on `busy`, so the next queued request
  // is picked up when the previous one finishes, and this keeps a request from being hired twice.
  const autoTried = useRef(new Set<string>());

  const intake = useCallback((req: HireRequest) => {
    if (seen.current.has(req.id)) return;
    seen.current.add(req.id);
    hireQueue.add(req);
  }, []);

  useEffect(() => {
    void window.cth.getConfig().then((c) => setCfg(c as HarnessConfig));
    void window.cth.hireListPending().then((l) => (l as HireRequest[]).forEach(intake));
    return window.cth.onHirePending((r) => intake(r as HireRequest));
  }, [intake]);

  // The request being handled: the one whose popup is up, else the first waiting (auto mode has no popup).
  const head = shownReq ?? queue[0];
  const done = useCallback((id: string) => { hireQueue.remove(id); setBusy(false); setError(undefined); setEngine(null); }, []);

  const approve = useCallback(async (req: HireRequest, eng: HireEngine, c: HarnessConfig) => {
    setBusy(true); setError(undefined);
    try {
      // Never a second agent for a role already on the team (awake or asleep, not fired).
      const norm = (v: string): string => v.trim().toLowerCase().replace(/\s+/g, ' ');
      const twin = useStore.getState().agents.find((a) => !a.archived && (norm(a.name) === norm(req.roleName) || norm(a.name) === norm(req.name)));
      if (twin) {
        await window.cth.hireResolve(req.id, { approved: false, error: `${twin.name} (id ${twin.id}) already has this role. Give the job to that agent; do not hire another.` });
        done(req.id);
        return;
      }
      const r = await hireLasting(req, eng, c);
      await window.cth.hireResolve(req.id, { approved: true, agentId: r.agentId, agentName: r.agentName, engine: r.engineLabel });
      done(req.id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // In auto mode there is no popup to retry from, and the effect below would try again at once, one more
      // agent each time. Report the failure to Michael instead and stop.
      if (c.hiringMode !== 'ask') {
        try { await window.cth.hireResolve(req.id, { approved: false, error: msg }); } catch { /* already resolved */ }
        done(req.id);
        return;
      }
      setError(msg); setBusy(false);
    }
  }, [done]);

  // Auto mode: no popup. The fresh config is read each time so a Settings change applies at once.
  useEffect(() => {
    if (!head || busy) return;
    const req = head;
    void window.cth.getConfig().then((c0) => {
      const c = c0 as HarnessConfig;
      setCfg(c);
      if (c.hiringMode !== 'ask') {
        if (autoTried.current.has(req.id)) return;
        autoTried.current.add(req.id);
        void approve(req, defaultEngine(c), c);
      } else {
        // Show the model the hire will really start on: light roles (QA, docs, sound) start on Haiku.
        const d = defaultEngine(c);
        const shown = isClaudeProvider(d.provider) && isLightRole(req.roleName, req.name) ? { ...d, model: LIGHT_ROLE_MODEL } : d;
        setEngine((cur) => cur ?? shown);
      }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [head?.id, busy]);

  if (!shownReq || !cfg || cfg.hiringMode !== 'ask' || !engine) return null;
  const decline = async (): Promise<void> => { await window.cth.hireResolve(head.id, { approved: false }); done(head.id); };
  const failAndClose = async (): Promise<void> => { await window.cth.hireResolve(head.id, { approved: false, error: error ?? 'failed' }); done(head.id); };
  const isNew = head.kind === 'new-role';

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(26,19,32,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 600 }}>
      <div style={{ width: 520, maxWidth: '92vw' }} role="dialog" aria-label={`${godName} wants to hire`}>
        <PixelPanel variant="dialog" title={isNew ? `${godName} wants to create a new agent` : `${godName} wants to hire ${head.roleName}`} style={{ padding: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13, color: 'var(--cth-ink-900)' }}>
            <div><strong>{head.name}</strong>: {head.roleDescription}</div>
            {isNew && <div style={{ color: 'var(--cth-ink-700)' }}>No role in the marketplace fits this job. Allow {godName} to create a new agent for the role &ldquo;{head.roleName}&rdquo;?</div>}
            <div style={{ color: 'var(--cth-ink-700)' }}><em>Why:</em> {head.reason}</div>
            <div style={{ color: 'var(--cth-ink-700)' }}><em>First job:</em> {head.objective.length > 280 ? `${head.objective.slice(0, 280)}…` : head.objective}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 12, color: 'var(--cth-ink-500)' }}>Model for this agent</span>
              <HireEnginePicker value={engine} onChange={setEngine} />
            </div>
            <div style={{ fontSize: 12, color: 'var(--cth-ink-500)' }}>Hired agents stay in your Agents list until you delete them.</div>
            {error && <div role="alert" style={{ color: 'var(--cth-coral, #c0392b)' }}>{error}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              {error
                ? <PixelButton variant="secondary" size="sm" onClick={() => void failAndClose()}>Give up</PixelButton>
                : <>
                    <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => hireQueue.later()}>Later</PixelButton>
                    <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => void decline()}>Decline</PixelButton>
                  </>}
              <PixelButton variant="primary" size="sm" disabled={busy} onClick={() => void approve(head, engine, cfg)}>
                {busy ? 'Hiring…' : error ? 'Try again' : isNew ? 'Create & hire' : 'Hire'}
              </PixelButton>
            </div>
            {queue.length > 1 && <div style={{ fontSize: 12, color: 'var(--cth-ink-500)' }}>{queue.length - 1} more waiting (also in Ask Me)</div>}
          </div>
        </PixelPanel>
      </div>
    </div>
  );
}
