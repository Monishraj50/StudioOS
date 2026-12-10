/**
 * Spec gate (Phase 6): a lightweight pre-build check, not the full EGM
 * draft→review ceremony (that stays a human/agent workflow choice — see
 * BUILD-PLAN.md "Build methodology" and `egm-lite` for the fast-track case).
 * This only catches the cheapest, most common failure: a task moved to
 * "doing" with no real spec, so the assignee starts building blind.
 *
 * Deliberately conservative: a task with ANY non-trivial description passes.
 * This is a tripwire for empty/placeholder cards, not a quality bar.
 */

const MIN_SPEC_CHARS = 20;

/** A placeholder is punctuation/whitespace only, or one of these filler
 *  phrases with nothing else — typed by a human clicking through fast, or an
 *  agent stubbing a card to fill a column. */
const PLACEHOLDER_PATTERN = /^(tbd|todo|wip|n\/a|none|fix(?:\s*it)?|do\s*this)[.!?\s]*$/i;

export interface SpecGateResult {
  ok: boolean;
  /** Set when !ok — why the card was blocked, for the UI to show verbatim. */
  reason?: string;
}

/** Checked on move-to-"doing" only: earlier columns are drafting, "blocked"
 *  and "done" never need a spec to be entered, and re-entering "doing" after
 *  a card already has real content is the common, harmless case. */
export function specGateCheck(description: string | undefined): SpecGateResult {
  const text = (description ?? '').trim();
  if (text.length < MIN_SPEC_CHARS) {
    return { ok: false, reason: 'specGate.tooShort' };
  }
  if (PLACEHOLDER_PATTERN.test(text)) {
    return { ok: false, reason: 'specGate.placeholder' };
  }
  return { ok: true };
}
