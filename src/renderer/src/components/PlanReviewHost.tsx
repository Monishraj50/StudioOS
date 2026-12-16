import { useEffect, useRef, useState } from 'react';
import { planQueue, usePendingPlans, useShownPlan, type PlanRequest } from '@/store/planQueue';
import { useStore } from '@/store/store';
import { PixelPanel } from './PixelPanel';
import { PixelButton } from './PixelButton';

/** "Michael's plan": the report, the tasks and who does them, his questions, and a box for changes.
 *  With open questions the answer goes back to him for a final plan; without, the plan can be approved,
 *  and only an approved plan reaches the kanban. */
export function PlanReviewHost({ godName = 'Michael' }: { godName?: string }) {
  const queue = usePendingPlans();
  const plan = useShownPlan();
  const [busy, setBusy] = useState(false);
  const [answers, setAnswers] = useState<string[]>([]);
  const [changes, setChanges] = useState('');
  const seen = useRef(new Set<string>());
  const agents = useStore((s) => s.agents);

  useEffect(() => {
    const intake = (p: PlanRequest): void => { if (!seen.current.has(p.id)) { seen.current.add(p.id); planQueue.add(p); } };
    void window.cth.planList().then((l) => (l as PlanRequest[]).forEach(intake));
    const offPending = window.cth.onPlanPending((p) => intake(p as PlanRequest));
    // Decided elsewhere (a reply from the phone): the popup closes.
    const offResolved = window.cth.onPlanResolved((id) => planQueue.remove(id));
    return () => { offPending(); offResolved(); };
  }, []);
  useEffect(() => { setAnswers([]); setChanges(''); }, [plan?.id]);

  if (!plan) return null;
  const hasQuestions = plan.questions.length > 0;
  const allAnswered = plan.questions.every((_, i) => (answers[i] ?? '').trim());
  const nameOf = (id?: string): string | undefined => (id ? agents.find((a) => a.id === id)?.name ?? id : undefined);
  const send = async (approved: boolean): Promise<void> => {
    setBusy(true);
    try { await window.cth.planResolve(plan.id, { approved, answers, changes }); } finally { planQueue.remove(plan.id); setBusy(false); }
  };
  const setAnswer = (i: number, v: string): void => setAnswers((cur) => { const n = [...cur]; n[i] = v; return n; });
  const box = { border: '1px solid var(--cth-ink-300)', padding: 8, background: 'var(--cth-cream-100, #fffdf6)' } as const;
  const label = { fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, color: 'var(--cth-ink-700)', marginBottom: 4 } as const;
  const input = { width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: 13, padding: 6, border: '1px solid var(--cth-ink-300)', background: '#fff', color: 'var(--cth-ink-900)' } as const;

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(26,19,32,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 600 }}>
      <div style={{ width: 720, maxWidth: '94vw' }} role="dialog" aria-label={`${godName}'s plan`}>
        <PixelPanel variant="dialog" title={`${godName}'s plan: ${plan.title}`} style={{ padding: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13, color: 'var(--cth-ink-900)', maxHeight: '78vh', overflowY: 'auto' }}>
            <div>
              <div style={label}>The plan</div>
              <div style={{ ...box, whiteSpace: 'pre-wrap', maxHeight: 260, overflowY: 'auto', lineHeight: '18px' }}>{plan.report}</div>
            </div>

            {plan.tasks.length > 0 && (
              <div>
                <div style={label}>Tasks ({plan.tasks.length})</div>
                <div style={box}>
                  {plan.tasks.map((t, i) => (
                    <div key={i} style={{ display: 'flex', gap: 8, padding: '3px 0', borderBottom: i < plan.tasks.length - 1 ? '1px dashed var(--cth-ink-300)' : 'none' }}>
                      <span style={{ color: 'var(--cth-ink-500)', minWidth: 18 }}>{i + 1}.</span>
                      <span style={{ flex: 1 }}>{t.title}{t.deps?.length ? <span style={{ color: 'var(--cth-ink-500)' }}> · after {t.deps.join(', ')}</span> : null}</span>
                      <span style={{ color: 'var(--cth-ink-700)', whiteSpace: 'nowrap' }}>{nameOf(t.agent) ?? (t.role ? `${t.role}${t.agent ? '' : ' (to hire)'}` : '')}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {plan.hires.length > 0 && (
              <div>
                <div style={label}>New hires this plan needs</div>
                <div style={box}>{plan.hires.join(', ')}<div style={{ fontSize: 12, color: 'var(--cth-ink-500)', marginTop: 4 }}>Each hire still follows your hiring setting after you approve.</div></div>
              </div>
            )}

            {hasQuestions && (
              <div>
                <div style={label}>{godName} needs your answers</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {plan.questions.map((q, i) => (
                    <div key={i} style={box}>
                      <div style={{ marginBottom: 6 }}><strong>{i + 1}. {q.q}</strong></div>
                      {q.options?.length ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                          {q.options.map((o) => (
                            <PixelButton key={o} size="sm" variant={answers[i] === o ? 'primary' : 'secondary'} onClick={() => setAnswer(i, o)}>{o}</PixelButton>
                          ))}
                        </div>
                      ) : null}
                      <input style={input} value={answers[i] ?? ''} placeholder={q.options?.length ? 'Or type your own answer' : 'Your answer'} onChange={(e) => setAnswer(i, e.target.value)} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div style={label}>Anything to change in this plan?</div>
              <textarea style={{ ...input, minHeight: 64, resize: 'vertical' }} value={changes} placeholder="Leave empty if the plan is fine" onChange={(e) => setChanges(e.target.value)} />
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center' }}>
              {hasQuestions && !allAnswered && <span style={{ fontSize: 12, color: 'var(--cth-ink-500)', marginRight: 'auto' }}>Answer the questions so {godName} can make the final plan.</span>}
              <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => planQueue.later()}>Later</PixelButton>
              {hasQuestions ? (
                <PixelButton variant="primary" size="sm" disabled={busy || !allAnswered} onClick={() => void send(false)}>Send answers</PixelButton>
              ) : (
                <>
                  <PixelButton variant="secondary" size="sm" disabled={busy || !changes.trim()} onClick={() => void send(false)}>Request changes</PixelButton>
                  <PixelButton variant="primary" size="sm" disabled={busy || !!changes.trim()} onClick={() => void send(true)}>Approve plan</PixelButton>
                </>
              )}
            </div>
            {queue.length > 1 && <div style={{ fontSize: 12, color: 'var(--cth-ink-500)' }}>{queue.length - 1} more plan{queue.length > 2 ? 's' : ''} waiting (also in Ask Me)</div>}
          </div>
        </PixelPanel>
      </div>
    </div>
  );
}
