import { useStore, type Agent } from '@/store/store';
import { disposeTerminal } from './terminalPool';

/** Fire an agent: close its terminal, take it off the floor, and tell the orchestrator so it re-plans the work
 *  the agent had instead of giving it more. Confirmed first. Returns false when the person backs out. */
export async function fireAgent(agent: Agent): Promise<boolean> {
  if (agent.isGod) return false;
  if (!window.confirm(`Fire ${agent.name}? Their terminal closes, they leave the team, and Michael is told to re-plan their open tasks. You can still find them under archived agents.`)) return false;
  if (agent.ptyId) {
    await window.cth.killPty(agent.ptyId);
    disposeTerminal(agent.ptyId);
  }
  useStore.getState().archiveAgent(agent.id);
  try { await window.cth.agentFired(agent.id); } catch { /* the agent is gone either way */ }
  return true;
}
