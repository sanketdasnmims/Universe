import { useEffect, useRef, useState } from 'react';
import { Mission } from '../mission/Mission';
import { patch, useStore } from '../state/store';
import { Cinema } from './Cinema';
import { Explorer } from './Explorer';
import { FlightDeck } from './FlightDeck';
import { StartScreen } from './StartScreen';

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mission, setMission] = useState<Mission | null>(null);
  const phase = useStore((s) => s.phase);
  const cinematic = useStore((s) => s.cinematic);
  const error = useStore((s) => s.error);
  const hidden = useStore((s) => s.hudHidden);

  useEffect(() => {
    let live: Mission | null = null, cancelled = false;
    Mission.create(canvas.current!).then((created) => {
      if (cancelled) return created.dispose();
      live = created;
      setMission(created);
      if (import.meta.env.DEV || location.hash === '#debug') Object.assign(window, { mission: created, store: useStore });
    }, (reason: unknown) => {
      console.error(reason);
      patch({ error: reason instanceof Error ? reason.message : 'The simulator could not start.' });
    });
    return () => { cancelled = true; live?.dispose(); };
  }, []);

  return (
    <main className={hidden ? 'app hud-hidden' : 'app'}>
      <canvas ref={canvas} aria-label="View from the ship" />
      {error && (
        <div className="fault" role="alert">
          <h1>Launch is on hold</h1>
          <p>{error}</p>
          <p>Universe needs WebGL 2. Check that hardware acceleration is on, then reload the page.</p>
        </div>
      )}
      {!error && (!mission || phase === 'pad') && <StartScreen mission={mission} />}
      {mission && phase !== 'pad' && phase !== 'flight' && (cinematic || phase === 'docked' ? <Cinema mission={mission} /> : <Explorer mission={mission} />)}
      {mission && phase === 'flight' && <FlightDeck mission={mission} />}
    </main>
  );
}
