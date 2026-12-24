import type { Mission } from '../mission/Mission';
import { useStore } from '../state/store';
import { Readings } from './Readings';

/** Letterboxed scenes: subtitles, a countdown, and a way to move on. */
export function Cinema({ mission }: { mission: Mission }) {
  const { phase, caption, countdown, cinematic } = useStore();
  return (
    <section className={cinematic ? 'cinema framed' : 'cinema'}>
      <Readings />
      {countdown !== null && <p className="countdown" key={countdown}>{countdown}</p>}
      {caption && <p className="caption" role="status">{caption}</p>}
      {phase === 'docked' ? (
        <div className="docked">
          <h2>International Space Station</h2>
          <p>Crewed without a break since November 2000. It circles Earth every 92 minutes. Your next ship is waiting ahead of the forward port.</p>
          <button className="primary" onClick={() => mission.act('board')}>Board the Meridian</button>
        </div>
      ) : (
        <button className="skip" onClick={() => mission.skip()}>Skip scene</button>
      )}
    </section>
  );
}
