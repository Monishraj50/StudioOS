/** Token plan C1: roles that do light, narrow work (QA, docs, sound) start on Haiku
 *  unless the person picked a model for that hire. Frontend/backend stay on the default. */
export const LIGHT_ROLE_MODEL = 'claude-haiku-5-5';
const LIGHT_ROLE = /\b(qa|quality|tester|testing|test engineer|technical writer|documentation|docs?|sound|audio|sfx)\b/i;
export function isLightRole(...parts: Array<string | undefined>): boolean {
  return LIGHT_ROLE.test(parts.filter(Boolean).join(' '));
}
