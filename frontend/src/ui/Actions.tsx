import type { Mission } from '../mission/Mission';
import { useStore } from '../state/store';

/** Whatever the current scene lets you do, main thing first. */
export function Actions({ mission }: { mission: Mission }) {
  const actions = useStore((s) => s.actions);
  if (!actions.length) return null;
  return (
    <div className="actions-row">
      {actions.map((a, i) => (
        <button key={a.id} className={i === 0 ? 'primary' : undefined} onClick={() => mission.act(a.id)}>
          {a.label}
          {a.key && <kbd>{a.key}</kbd>}
        </button>
      ))}
    </div>
  );
}
