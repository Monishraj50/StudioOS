
/** The registry keeps historical identities. Only the current floor may wake
 * automatically; an old folder or unread inbox is not a hire or a reopen. */
export function localDemandAllowed(
  id: string,
  agent: { archived?: boolean; stopped?: boolean; restoreHold?: string; onHold?: boolean; role?: string; isGod?: boolean; isAssistant?: boolean } | undefined,
  roster: { agents: unknown[]; restorable: unknown[] } | null,
  godId: string | null
): boolean {
  if (!agent || agent.archived || agent.stopped || agent.restoreHold || agent.onHold || agent.role === 'temp') return false;
  if (id === godId || agent.isGod || agent.isAssistant) return true;
  // An agent the hive knows (not archived, not stopped, not a temp: checked above)
  // but the floor roster does not list has simply drifted out of roster.json; it is
  // still on the team, so mail wakes it and its card returns to the floor. Only a
  // roster row that says the agent was retired or never started keeps it asleep.
  const rows = [...(roster?.agents ?? []), ...(roster?.restorable ?? [])]
    .filter((row): row is { id?: unknown; archived?: boolean; neverStarted?: boolean; retiredOn?: string } => !!row && typeof row === 'object')
    .filter((row) => row.id === id);
  if (!rows.length) return true;
  return rows.some((card) => !card.archived && !card.neverStarted && !card.retiredOn);
}
