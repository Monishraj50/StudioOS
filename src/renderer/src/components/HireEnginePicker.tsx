import type { CSSProperties } from 'react';
import { modelProvidersForAgent, modelsForProvider, type AgentProvider } from '@/store/config';

/** The engine + model pair a hire starts with. Used by Settings (the default for
 *  every hire) and by the "Michael wants to hire ..." popup (this hire's choice).
 *  A model id belongs to ONE engine, so changing the engine clears the model. */
export interface HireEngine { provider: AgentProvider; model?: string }

const select: CSSProperties = {
  fontSize: 12, padding: '4px 6px', background: 'var(--cth-paper, #fff)',
  color: 'var(--cth-ink-900)', border: '1px solid var(--cth-ink-300)', minWidth: 140
};

export function HireEnginePicker({ value, onChange }: { value: HireEngine; onChange: (v: HireEngine) => void }) {
  const providers = modelProvidersForAgent(false);
  const models = modelsForProvider(value.provider);
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <select
        aria-label="Engine" style={select} value={value.provider}
        onChange={(e) => onChange({ provider: e.target.value as AgentProvider, model: undefined })}
      >
        {providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
      </select>
      <select
        aria-label="Model" style={select} value={value.model ?? ''}
        onChange={(e) => onChange({ provider: value.provider, model: e.target.value || undefined })}
      >
        <option value="">CLI default</option>
        {models.filter((m) => m.id).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
      </select>
    </div>
  );
}
