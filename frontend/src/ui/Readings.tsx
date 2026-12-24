import { useStore } from '../state/store';

export function Readings() {
  const readings = useStore((s) => s.readings);
  return (
    <dl className="readings">
      {readings.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
