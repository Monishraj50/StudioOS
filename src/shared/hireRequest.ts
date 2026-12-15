/**
 * A hire request: Michael's ask to add a LASTING agent to the floor, written as
 * <hive>/hire-requests/<id>.json and shown to the person as an approval popup
 * (or hired straight away when Settings says auto). The file is untrusted input:
 * a role id must exist in the roster, every text field is length-capped, and it
 * can never carry a command or a model; the person (or the Settings default)
 * picks the engine.
 */

export interface HireRequest {
  id: string;
  /** 'role': an existing marketplace role. 'new-role': none fits, Michael asks to create one. */
  kind: 'role' | 'new-role';
  professionalId?: string;
  roleName: string;
  roleDescription: string;
  roleGoal?: string;
  /** Display name for the new agent. */
  name: string;
  /** Why Michael wants this hire, shown in the popup. */
  reason: string;
  /** The job handed to the agent once it is hired. */
  objective: string;
  /** Folder the agent works in. */
  cwd?: string;
}

export type ParsedHire = { ok: true; request: HireRequest } | { ok: false; error: string };

const cap = (v: unknown, n: number): string => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export function hireIdFrom(raw: unknown, fileName: string): string {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const base = typeof o.id === 'string' && o.id.trim() ? o.id.trim() : fileName.replace(/\.json$/i, '');
  return base.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 64) || 'hire';
}

export function slugRoleId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'custom-role';
}

/** `lookup` resolves a role id from the roster (built-ins, installed and catalog). */
export function parseHireRequest(
  raw: unknown,
  fileName: string,
  lookup: (id: string) => { name: string; description: string; goal?: string } | undefined
): ParsedHire {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'not a JSON object' };
  const o = raw as Record<string, unknown>;
  const id = hireIdFrom(o, fileName);
  const objective = cap(o.objective, 4000);
  if (!objective) return { ok: false, error: 'objective is required' };
  const reason = cap(o.reason, 600) || 'Needed for the current plan.';
  const cwd = cap(o.cwd, 1000) || undefined;
  const pid = cap(o.professionalId, 80);
  if (pid) {
    const role = lookup(pid);
    if (!role) return { ok: false, error: `professionalId "${pid}" is not in the role roster` };
    return { ok: true, request: {
      id, kind: 'role', professionalId: pid, roleName: role.name, roleDescription: role.description, roleGoal: role.goal,
      name: cap(o.name, 60) || role.name, reason, objective, cwd
    } };
  }
  const nr = (o.newRole && typeof o.newRole === 'object' ? o.newRole : null) as Record<string, unknown> | null;
  const roleName = cap(nr?.name, 60);
  const roleDescription = cap(nr?.description, 500);
  if (!roleName || !roleDescription) return { ok: false, error: 'give either professionalId or newRole {name, description}' };
  return { ok: true, request: {
    id, kind: 'new-role', roleName, roleDescription, roleGoal: cap(nr?.goal, 1000) || undefined,
    name: cap(o.name, 60) || roleName, reason, objective, cwd
  } };
}
