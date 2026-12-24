import type { Mission } from '../mission/Mission';
import type { QualityLevel } from '../render/quality';
import { useStore } from '../state/store';

const LEVELS: { value: QualityLevel; label: string }[] = [
  { value: 'low', label: 'Laptop' },
  { value: 'medium', label: 'Standard' },
  { value: 'high', label: 'Film' },
];

export function StartScreen({ mission }: { mission: Mission | null }) {
  const quality = useStore((s) => s.quality);
  return (
    <section className={mission ? 'start' : 'start start-loading'}>
      <div className="start-copy">
        <h1>Universe</h1>
        {mission ? (
          <>
            <p>Suit up, ride a rocket to the Space Station, board a warp ship, and set foot on other worlds.</p>
            <div className="actions">
              <button className="primary" onClick={() => mission.launch()}>Begin</button>
              <button onClick={() => mission.skip()}>Skip to the countdown</button>
              <button onClick={() => mission.takeHelm()}>Skip to open flight</button>
            </div>
            <fieldset className="quality">
              <legend>Picture quality</legend>
              {LEVELS.map(({ value, label }) => (
                <label key={value}>
                  <input type="radio" name="quality" checked={quality === value} onChange={() => mission.setQuality(value)} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          </>
        ) : (
          <p role="status">Fuelling. Loading 40,000 real stars.</p>
        )}
      </div>
    </section>
  );
}
