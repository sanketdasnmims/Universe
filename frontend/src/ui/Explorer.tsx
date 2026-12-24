import { type PointerEvent, useRef, useState } from 'react';
import type { Mission } from '../mission/Mission';
import { useStore } from '../state/store';
import { Actions } from './Actions';
import { Readings } from './Readings';

/** Shown while the player is on foot, in the rover or in the Sparrow. */
export function Explorer({ mission }: { mission: Mission }) {
  const { hint, caption, visor, sections, section, story, muted, phase } = useStore();
  return (
    <section className="explorer">
      {visor && <div className="visor" aria-hidden="true" />}
      <Readings />
      <div className="tools"><button onClick={() => mission.setMuted(!muted)}>{muted ? 'Sound off' : 'Sound on'}</button></div>
      {story && <article className="room" key={story.title}><h2>{story.title}</h2><p>{story.text}</p></article>}
      {caption && <p className="caption" role="status">{caption}</p>}
      <div className="explorer-foot">
        {sections.length > 0 && (
          <nav className="sections" aria-label="Parts of the ship">
            {sections.map((s) => <button key={s.id} aria-pressed={s.id === section} onClick={() => mission.act(s.id)}>{s.label}</button>)}
          </nav>
        )}
        <Actions mission={mission} />
        {hint && <p className="hint">{hint}</p>}
      </div>
      {phase !== 'closeup' || hint ? <Stick mission={mission} /> : null}
    </section>
  );
}

/** Thumb stick for touch screens. */
function Stick({ mission }: { mission: Mission }) {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const move = (e: PointerEvent) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = base.current!.getBoundingClientRect(), r = box.width / 2;
    let x = (e.clientX - box.left - r) / r, y = (e.clientY - box.top - r) / r;
    const length = Math.hypot(x, y);
    if (length > 1) { x /= length; y /= length; }
    setKnob({ x, y });
    mission.steer({ x, y: -y });
  };
  const release = () => { setKnob({ x: 0, y: 0 }); mission.steer(null); };
  return (
    <div className="stick" ref={base} aria-hidden="true" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }} onPointerMove={move} onPointerUp={release} onPointerCancel={release}>
      <i style={{ transform: `translate(${knob.x * 34}px, ${knob.y * 34}px)` }} />
    </div>
  );
}
