import { useEffect, useRef } from 'react';
import type { Mission } from '../mission/Mission';

const POOL = 14;

/** Labels move every frame, so they are placed directly instead of through React state. */
export function Markers({ mission }: { mission: Mission }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const nodes = [...root.current!.children] as HTMLElement[];
    const place = () => {
      frame = requestAnimationFrame(place);
      const markers = mission.markers();
      nodes.forEach((node, i) => {
        const m = markers[i];
        node.hidden = !m;
        if (!m) return;
        node.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px)`;
        node.classList.toggle('selected', m.selected);
        const [name, detail] = node.querySelectorAll('b, span');
        if (name.textContent !== m.name) name.textContent = m.name;
        if (detail.textContent !== m.detail) detail.textContent = m.detail;
      });
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [mission]);
  return (
    <div className="markers" ref={root} aria-hidden="true">
      {Array.from({ length: POOL }, (_, i) => <div key={i} hidden><i /><b /><span /></div>)}
    </div>
  );
}
