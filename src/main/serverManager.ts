import { execFile, spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

/** One local server found listening, and where it was started from. */
export interface RunningServer { pid: number; port: number; url: string; cwd: string; process: string }

const run = (cmd: string, args: string[]): Promise<string> =>
  new Promise((ok) => { execFile(cmd, args, { timeout: 8000, maxBuffer: 4 * 1024 * 1024 }, (_e, out) => ok(String(out ?? ''))); });

const inside = (child: string, root: string): boolean => {
  const c = resolve(child); const r = resolve(root);
  return c === r || c.startsWith(r + sep);
};

/** An agent's own CLI listens on a local port too (Claude Code's sandbox proxy). Its process is named after its
 *  version ("2.1.348") and it answers every request with HTTP 407, so it is never a project's server. */
export const isAgentCliListener = (processName: string): boolean => /^\d+\.\d+\.\d+/.test(processName.trim());

/** Every TCP listener whose working folder is inside one of `roots` (the office and the project folders). Uses
 *  lsof, so it finds a server however it was started: by an agent, by Michael's request, or by hand. Not
 *  available on Windows: it then finds none. */
export async function scanServers(roots: readonly string[]): Promise<RunningServer[]> {
  if (process.platform === 'win32' || !roots.length) return [];
  const listen = await run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcn']);
  const byPid = new Map<number, { name: string; ports: number[] }>();
  let cur = 0;
  for (const line of listen.split('\n')) {
    const k = line[0]; const v = line.slice(1);
    if (k === 'p') { cur = Number(v); if (!byPid.has(cur)) byPid.set(cur, { name: '', ports: [] }); }
    else if (k === 'c' && byPid.has(cur)) byPid.get(cur)!.name = v;
    else if (k === 'n' && byPid.has(cur)) {
      const port = Number(v.slice(v.lastIndexOf(':') + 1));
      if (Number.isInteger(port) && port > 0 && !byPid.get(cur)!.ports.includes(port)) byPid.get(cur)!.ports.push(port);
    }
  }
  const pids = [...byPid.keys()].filter((p) => p !== process.pid);
  if (!pids.length) return [];
  const cwds = await run('lsof', ['-a', '-nP', '-d', 'cwd', '-p', pids.join(','), '-Fpn']);
  const out: RunningServer[] = [];
  let pid = 0;
  for (const line of cwds.split('\n')) {
    if (line[0] === 'p') pid = Number(line.slice(1));
    else if (line[0] === 'n' && roots.some((r) => inside(line.slice(1), r))) {
      const info = byPid.get(pid);
      if (info && !isAgentCliListener(info.name)) for (const port of info.ports) out.push({ pid, port, url: `http://localhost:${port}`, cwd: line.slice(1), process: info.name });
    }
  }
  return out.sort((a, b) => a.port - b.port);
}

/** Only ordinary ways of starting a dev server. The request is a file an agent wrote, so it is held to this. */
const SAFE_START = /^(npm|npx|pnpm|yarn|bun|node|python3?|uvicorn|flask|vite|next|php|ruby|rails|go|cargo|deno|http-server|serve)\b[^;&|`$<>\n]*$/;
export const isSafeServerCommand = (c: string): boolean => c.length <= 300 && SAFE_START.test(c.trim());

/** Start `command` in `cwd` detached, logging to `logDir/<id>.log`, and let it outlive the app. */
export function startServer(id: string, command: string, cwd: string, logDir: string): { ok: boolean; log: string; error?: string } {
  const log = join(logDir, `${id.replace(/[^A-Za-z0-9._-]/g, '-')}.log`);
  try {
    mkdirSync(logDir, { recursive: true });
    const fd = openSync(log, 'a');
    const child = spawn('sh', ['-c', command], { cwd, detached: true, stdio: ['ignore', fd, fd], env: { ...process.env, BROWSER: 'none' } });
    child.on('error', () => { /* shows in the log scan as no server */ });
    child.unref();
    closeSync(fd);
    return { ok: true, log };
  } catch (e) { return { ok: false, log, error: e instanceof Error ? e.message : String(e) }; }
}
