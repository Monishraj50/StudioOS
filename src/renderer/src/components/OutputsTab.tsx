import { useEffect, useMemo, useState } from 'react';
import { parseTasks, type HiveTask } from './TasksKanban';

interface GodOut { url?: string; title?: string; summary: string; at?: string }
interface Artifact { kind: 'link' | 'file'; value: string; from: string; at: string }

const URL_RE = /https?:\/\/[^\s<>"')\]]+/g;
// An absolute path, or one under hive/ (which is where agents say they saved things).
const FILE_RE = /(?:\/Users\/|\/home\/|~\/|\bhive\/)[^\s<>"'`)\]]*\.[A-Za-z0-9]{1,8}\b/g;

/** Links and saved files named in finished work. Text from agents, so every value is only ever
 *  opened in the browser (http/https) or revealed in the file browser, never executed. */
function artifactsOf(tasks: HiveTask[], home: string): Artifact[] {
  const out: Artifact[] = [];
  const seen = new Set<string>();
  for (const t of tasks) {
    if (t.status !== 'done') continue;
    const text = `${t.result ?? ''}\n${t.description ?? ''}`;
    const at = t.doneAt ?? t.updatedAt ?? t.createdAt;
    for (const m of text.match(URL_RE) ?? []) {
      const v = m.replace(/[.,;:]+$/, '');
      if (!seen.has(v)) { seen.add(v); out.push({ kind: 'link', value: v, from: t.title, at }); }
    }
    for (const m of text.match(FILE_RE) ?? []) {
      const v = m.replace(/[.,;:]+$/, '');
      const abs = v.startsWith('hive/') ? `${home}/${v}` : v;
      if (!NOT_OUTPUT.test(abs) && !seen.has(abs)) { seen.add(abs); out.push({ kind: 'file', value: abs, from: t.title, at }); }
    }
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}

// Logs and the app's own bookkeeping are not outputs.
const NOT_OUTPUT = /\.(log|jsonl|lock|pid|tmp)$|\/hive\/(?!projects\/)|^hive\/(?!projects\/)|\/\.(done|failed)\//i;
const LOCAL_URL = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:(\d+))?/i;
/** A local link is only worth showing while something is answering on its port. */
const localPort = (u: string): number | null => { const m = LOCAL_URL.exec(u); return m ? Number(m[3] || 80) : null; };

const when = (iso?: string): string => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
};

const card = { padding: '8px 10px', border: '1px solid var(--cth-ink-300)', background: 'var(--cth-cream-100, #fffdf6)', marginBottom: 8, fontSize: 12, lineHeight: '16px', color: 'var(--cth-ink-900)' } as const;
const h = { margin: '10px 10px 6px', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, color: 'var(--cth-ink-700)' } as const;

/** Everything Michael's team has produced: his published outputs, and the links and files named in
 *  finished work. */
export function OutputsTab() {
  const [outs, setOuts] = useState<GodOut[]>([]);
  const [tasks, setTasks] = useState<HiveTask[]>([]);
  const [home, setHome] = useState('');
  const [servers, setServers] = useState<{ pid: number; port: number; url: string; cwd: string; process: string }[]>([]);

  useEffect(() => {
    let alive = true;
    void window.cth.getConfig().then((c) => { if (alive) setHome((c as { harnessHome?: string }).harnessHome ?? ''); });
    const read = async (): Promise<void> => {
      try { const l = await window.cth.godOutputList(); if (alive) setOuts((cur) => (JSON.stringify(cur) === JSON.stringify(l) ? cur : l)); } catch { /* keep last */ }
      try { const sv = await window.cth.serversList(); if (alive) setServers((cur) => (JSON.stringify(cur) === JSON.stringify(sv) ? cur : sv)); } catch { /* keep last */ }
      try { const t = parseTasks(await window.cth.hiveTasks()); if (alive) setTasks(t); } catch { /* keep last */ }
    };
    void read();
    const t = setInterval(read, 2000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const [exists, setExists] = useState<Record<string, boolean>>({});
  const allArts = useMemo(() => artifactsOf(tasks, home), [tasks, home]);
  const filePaths = useMemo(() => allArts.filter((a) => a.kind === 'file').map((a) => a.value), [allArts]);
  const fileKey = filePaths.join('\n');
  useEffect(() => {
    let alive = true;
    const check = async (): Promise<void> => {
      if (!filePaths.length) return;
      try {
        const r = await window.cth.pathsExist(filePaths);
        if (alive) setExists((cur) => { const n = Object.fromEntries(filePaths.map((p, i) => [p, !!r[i]])); return JSON.stringify(cur) === JSON.stringify(n) ? cur : n; });
      } catch { /* keep last */ }
    };
    void check();
    const t = setInterval(check, 4000);
    return () => { alive = false; clearInterval(t); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileKey]);
  const livePorts = useMemo(() => new Set(servers.map((s) => s.port)), [servers]);
  // Only what is available right now: files still on disk, local links with a server behind them.
  const arts = useMemo(() => allArts.filter((a) => {
    if (a.kind === 'file') return exists[a.value] === true;
    const port = localPort(a.value);
    return port === null || livePorts.has(port);
  }), [allArts, exists, livePorts]);
  const liveOuts = useMemo(() => outs.filter((o) => {
    if (!o.url) return false; // a summary with nothing to open is a log line, not an output
    const port = localPort(o.url);
    return port === null || livePorts.has(port);
  }), [outs, livePorts]);
  const link = (url: string) => (
    <a href={url} onClick={(e) => { e.preventDefault(); void window.cth.openExternal(url); }}
      style={{ color: 'var(--cth-ink-900)', textDecoration: 'underline', cursor: 'pointer', overflowWrap: 'anywhere' }}>{url}</a>
  );

  return (
    <div data-outputs-tab style={{ height: '100%', overflowY: 'auto', paddingBottom: 10 }}>
      <div style={h}>Running servers</div>
      {servers.length === 0 && <div style={{ ...card, margin: '0 10px 8px', color: 'var(--cth-ink-700)' }}>No project server is running. Ask Michael to show a project and he starts it.</div>}
      {servers.map((s) => (
        <div key={`${s.pid}-${s.port}`} style={{ ...card, margin: '0 10px 8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <strong>{s.cwd.split('/').filter(Boolean).pop()}</strong>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--cth-ink-700)' }}>
              {s.process}
              <button type="button" title={`Stop the server on port ${s.port}`}
                onClick={() => { if (window.confirm(`Stop the server at ${s.url}?`)) { void window.cth.serversStop(s.pid).then(() => setServers((cur) => cur.filter((x) => x.pid !== s.pid))); } }}
                style={{ cursor: 'pointer', padding: '2px 8px', borderRadius: 6, border: '1px solid var(--cth-ink-700)', background: 'transparent', color: 'inherit', font: 'inherit' }}>Stop</button>
            </span>
          </div>
          <a href={s.url} onClick={(e) => { e.preventDefault(); void window.cth.serversOpen(s.port); }}
            style={{ color: 'var(--cth-ink-900)', textDecoration: 'underline', cursor: 'pointer' }}>{s.url}</a>
        </div>
      ))}
      <div style={h}>Michael's outputs</div>
      {liveOuts.length === 0 && <div style={{ ...card, margin: '0 10px 8px', color: 'var(--cth-ink-700)' }}>Nothing available right now.</div>}
      {liveOuts.map((o, i) => (
        <div key={`${o.at}-${i}`} style={{ ...card, margin: '0 10px 8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <strong>{o.title || 'Output'}</strong><span style={{ color: 'var(--cth-ink-700)' }}>{when(o.at)}</span>
          </div>
          {o.summary && <div style={{ color: 'var(--cth-ink-700)' }}>{o.summary}</div>}
          {o.url && <div>{link(o.url)}</div>}
        </div>
      ))}
      <div style={h}>Files and links from finished work</div>
      {arts.length === 0 && <div style={{ ...card, margin: '0 10px 8px', color: 'var(--cth-ink-700)' }}>No files or links available right now.</div>}
      {arts.map((a) => (
        <div key={`${a.kind}-${a.value}`} style={{ ...card, margin: '0 10px 8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ color: 'var(--cth-ink-700)' }}>{a.kind === 'file' ? 'File' : 'Link'} · {a.from}</span>
            <span style={{ color: 'var(--cth-ink-700)' }}>{when(a.at)}</span>
          </div>
          {a.kind === 'link' ? link(a.value) : (
            <a href="#" onClick={(e) => { e.preventDefault(); void window.cth.revealPath(a.value); }}
              style={{ color: 'var(--cth-ink-900)', textDecoration: 'underline', cursor: 'pointer', overflowWrap: 'anywhere' }}>{a.value}</a>
          )}
        </div>
      ))}
    </div>
  );
}
