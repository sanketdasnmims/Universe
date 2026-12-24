import { useState } from 'react';
import { KIND_LABEL } from '../core/catalog';
import type { Mission } from '../mission/Mission';
import { SPEED_PRESETS, throttleToSpeed } from '../sim/Ship';
import { formatSpeed } from '../core/units';
import { type CameraMode, patch, useStore } from '../state/store';
import { Actions } from './Actions';
import { Markers } from './Markers';
import { NavPanel } from './NavPanel';
import { Readings } from './Readings';

const CAMERA_LABEL: Record<CameraMode, string> = { chase: 'Chase', nose: 'Nose', orbit: 'Orbit' };
const JUMP_LABEL = { turn: 'Coming about', slingshot: 'Slingshot', warp: 'Warp', orbit: 'Orbit insertion' };
const KEYS: [string, string][] = [
  ['Drag or arrows', 'Steer'], ['W / S or wheel', 'Speed up / slow down'], ['Q / E', 'Roll'], ['Space', 'Stop'],
  ['N', 'Destinations'], ['J', 'Engage warp'], ['C', 'Change camera'], ['H', 'Hide everything'],
];

export function FlightDeck({ mission }: { mission: Mission }) {
  const caption = useStore((s) => s.caption);
  const { targetId, bodies, jump, jumpProgress, navOpen, helpOpen, camera, muted } = useStore();
  const target = bodies.find((b) => b.id === targetId);
  return (
    <>
      <Markers mission={mission} />
      <section className={jump ? 'deck jumping' : 'deck'}>
        <Readings />
        <div className="tools">
          <button onClick={() => mission.cycleCamera()}>Camera: {CAMERA_LABEL[camera]}</button>
          <button onClick={() => mission.setMuted(!muted)}>{muted ? 'Sound off' : 'Sound on'}</button>
          <button aria-pressed={helpOpen} onClick={() => patch({ helpOpen: !helpOpen })}>Controls</button>
        </div>
        {!jump && <StoryCard mission={mission} />}
        {jump && caption && <p className="caption" role="status">{caption}</p>}
        {helpOpen && !navOpen && (
          <dl className="help">
            {KEYS.map(([key, use]) => <div key={key}><dt>{key}</dt><dd>{use}</dd></div>)}
          </dl>
        )}
        <div className="helm">
          {jump ? (
            <div className="jump" role="status">
              <b>{JUMP_LABEL[jump]}</b>
              <span>{target?.name}</span>
              <progress value={jumpProgress} max={1} />
              <button onClick={() => mission.skip()}>Skip ahead</button>
            </div>
          ) : (
            <>
              <Throttle mission={mission} />
              <div className="course">
                <button onClick={() => patch({ navOpen: !navOpen })} aria-expanded={navOpen}>{target ? target.name : 'Choose a destination'}</button>
                <button className="primary" disabled={!target} onClick={() => mission.engage()}>Engage warp</button>
              </div>
            </>
          )}
        </div>
      </section>
      {navOpen && !jump && <NavPanel mission={mission} />}
    </>
  );
}

function Throttle({ mission }: { mission: Mission }) {
  const throttle = useStore((s) => s.throttle);
  const braking = useStore((s) => s.braking);
  return (
    <div className="throttle">
      <label htmlFor="throttle">{braking ? 'Holding back: something is ahead' : `Set speed ${formatSpeed(throttleToSpeed(throttle))}`}</label>
      <input id="throttle" type="range" min={0} max={1} step={0.002} value={throttle} onChange={(e) => mission.setThrottle(Number(e.target.value))} />
      <div className="presets">
        <button onClick={() => mission.setThrottle(0)}>Stop</button>
        {SPEED_PRESETS.map((p) => <button key={p.label} onClick={() => mission.setSpeed(p.speed)}>{p.label}</button>)}
      </div>
    </div>
  );
}

function StoryCard({ mission }: { mission: Mission }) {
  const body = useStore((s) => s.bodies.find((b) => b.id === s.arrivedId));
  const actions = useStore((s) => s.actions);
  const [closed, setClosed] = useState<string | null>(null);
  if (!body || closed === body.id) return actions.length ? <div className="story"><Actions mission={mission} /></div> : null;
  return (
    <article className="story" key={body.id}>
      <p className="kind">{KIND_LABEL[body.kind]}</p>
      <h2>{body.name}</h2>
      <p>{body.description}</p>
      <dl>
        {Object.entries(body.facts).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <Actions mission={mission} />
      <button className="quiet" onClick={() => setClosed(body.id)}>Close</button>
    </article>
  );
}
