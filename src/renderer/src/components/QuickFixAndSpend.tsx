import { useEffect, useState } from 'react';
import { PixelButton } from './PixelButton';

/** Token plan B3/B4 (quick fix) and E1 (spend). English only for now: the strings are not in the locale files yet. */

const titleStyle: React.CSSProperties = {
  fontFamily: 'var(--cth-font-display)', fontSize: 9, lineHeight: '12px', color: 'var(--cth-ink-500)', marginBottom: 6
};
const fieldStyle: React.CSSProperties = {
  width: '100%', resize: 'none', padding: '6px 8px', background: 'var(--cth-paper-100)', border: 'none',
  boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)', fontFamily: 'var(--cth-font-mono)', fontSize: 12,
  lineHeight: '17px', color: 'var(--cth-ink-900)', outline: 'none', boxSizing: 'border-box'
};
const selectStyle: React.CSSProperties = {
  padding: '3px 6px', background: 'var(--cth-paper-100)', border: 'none', boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)',
  fontFamily: 'var(--cth-font-ui)', fontSize: 12, color: 'var(--cth-ink-900)', cursor: 'pointer', minWidth: 0, maxWidth: '100%'
};

/** A small task straight to an agent, or to a new Haiku temp, without waking the orchestrator. */
export function QuickFixSection({ agents }: { agents: { id: string; name: string }[] }) {
  const [target, setTarget] = useState('@temp');
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (): Promise<void> => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const r = await window.cth.quickFix({ text, target });
      if (r.ok) { setText(''); setMsg(`Sent (${r.cardId}). It shows on the board as doing.`); }
      else setMsg(r.error ?? 'Could not send it.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setTimeout(() => setMsg(null), 6000);
    }
  };
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={titleStyle}>QUICK FIX (WITHOUT THE ORCHESTRATOR)</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <select value={target} onChange={(e) => setTarget(e.target.value)} style={selectStyle}>
          <option value="@temp">A new Haiku temp (cheapest)</option>
          {agents.map((a) => (<option key={a.id} value={a.id}>{a.name}</option>))}
        </select>
      </div>
      <textarea
        value={text} onChange={(e) => setText(e.target.value)} rows={2} style={fieldStyle}
        placeholder="One small fix, e.g. make the Save button blue. Bigger work: use the box above."
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
        <PixelButton variant="primary" size="sm" onClick={send} disabled={!text.trim() || busy}>Send</PixelButton>
        {msg && <span style={{ fontSize: 12, color: 'var(--cth-ink-500)' }}>{msg}</span>}
      </div>
    </div>
  );
}

/** What the office spent today and this week, from the cost ledger. */
export function SpendSection({ godName }: { godName: string }) {
  type Report = Awaited<ReturnType<typeof window.cth.costReport>>;
  const [report, setReport] = useState<Report>(null);
  useEffect(() => {
    let live = true;
    const load = (): void => { void window.cth.costReport().then((r) => { if (live) setReport(r); }).catch(() => undefined); };
    load();
    const timer = setInterval(load, 30_000);
    return () => { live = false; clearInterval(timer); };
  }, []);
  if (!report) return null;
  const usd = (n: number): string => `$${n.toFixed(2)}`;
  const share = report.godShareToday;
  const high = share !== null && share > report.godShareAlert;
  const name = (id: string): string => report.names[id] ?? id;
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={titleStyle}>SPEND</div>
      <div style={{ fontSize: 12, color: 'var(--cth-ink-900)', marginBottom: 4 }}>
        Today {usd(report.today.totalUsd)} · this week {usd(report.week.totalUsd)}
        {share !== null && (
          <span style={{ color: high ? '#c0392b' : 'var(--cth-ink-500)' }}>
            {' '}· {godName} {Math.round(share * 100)}% of today (target {Math.round(report.godShareAlert * 100)}% or less)
          </span>
        )}
      </div>
      {report.today.agents.slice(0, 6).map((a) => (
        <div key={a.agentId} style={{ fontSize: 11, color: 'var(--cth-ink-500)', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>{name(a.agentId)}</span>
          <span>{usd(a.usd)} · {Math.round(a.workTokens / 1000)}K work tokens · {a.turns} turns</span>
        </div>
      ))}
      {report.cards.length > 0 && (
        <div style={{ marginTop: 6 }}>
          <div style={{ fontSize: 11, color: 'var(--cth-ink-900)' }}>Recent cards (builder cost only, estimate)</div>
          {report.cards.map((c) => (
            <div key={c.id} style={{ fontSize: 11, color: 'var(--cth-ink-500)', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.id} {c.title}</span>
              <span style={{ flexShrink: 0 }}>{usd(c.usd)} · {Math.round(c.workTokens / 1000)}K · {name(c.assignee)}</span>
            </div>
          ))}
        </div>
      )}
      <div style={{ fontSize: 12, color: 'var(--cth-ink-500)' }}>Per project cost is not tracked yet.</div>
    </div>
  );
}
