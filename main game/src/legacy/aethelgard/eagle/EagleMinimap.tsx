/** The map in the village's corner: the overhead picture of the land (or the village close up), the observer's
 * position and heading, villagers as dots and the named places. Clicking it flies the eagle, or glides the god
 * camera, to that spot. M opens the large map. */
const displayPixelRatio=()=>window.devicePixelRatio||1;
import { useEffect, useRef, useState } from 'react';
import { EAGLE_COPY } from '../../../../../shared/legacy/aethelgard/eagle/eagle-copy';
import type {EagleSnapshot,EagleView} from './eagle-mode';
export interface FlightControls {
  setEagle(active:boolean):boolean;
  setEagleHandlers(handlers:{godMode():void;toggleMap():void}):void;
  prepareEagleMaps():boolean;
  eagleMaps():{world:EagleMapLayer|null;village:EagleMapLayer|null};
  mapLandmarks():{id:string;x:number;z:number}[];
  villagerPoints():{x:number;z:number}[];
  cameraOnMap():{x:number;z:number;yaw:number};
  eagleSnapshot():EagleSnapshot|null;
  flyTo(x:number,z:number):void;
  setEagleView(view:EagleView):void;
}
import type { EagleMapLayer } from './eagle-mode';
import './eagle-hud.css';

const PLACE_NAMES: Record<string, string> = { well: 'Well', church: 'Church', 'temple-ruins': 'Temple', 'western-fort': 'Fort' };

export function EagleMinimap({ view, eagle, large, onLarge }: { readonly view: FlightControls; readonly eagle: boolean; readonly large: boolean; readonly onLarge: (open: boolean) => void }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [layer, setLayer] = useState<'world' | 'village'>('village');
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(view.prepareEagleMaps()); }, [view]);
  useEffect(() => {
    if (!ready) { const retry = window.setInterval(() => { if (view.prepareEagleMaps()) { setReady(true); window.clearInterval(retry); } }, 1500); return () => window.clearInterval(retry); }
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const target = canvas.current, maps = view.eagleMaps(), map: EagleMapLayer | null = maps[layer] ?? maps.world;
      if (!target || !map) return;
      const size = target.clientWidth || 220, ratio = displayPixelRatio();
      if (target.width !== Math.round(size * ratio) || target.height !== Math.round(size * ratio * map.canvas.height / map.canvas.width)) { target.width = Math.round(size * ratio); target.height = Math.round(size * ratio * map.canvas.height / map.canvas.width); }
      const c = target.getContext('2d')!, w = target.width, h = target.height;
      c.drawImage(map.canvas, 0, 0, w, h);
      const toPixel = (x: number, z: number) => { const { u, v } = map.projection.toMap(x, z); return [u * w, v * h] as const; };
      const inside = (px: number, py: number) => px >= 0 && py >= 0 && px <= w && py <= h;
      // Named places.
      c.font = `${Math.round(10 * ratio)}px Barlow, sans-serif`; c.textAlign = 'center';
      const villageScale = map === maps.village;
      for (const mark of view.mapLandmarks()) {
        const [px, py] = toPixel(mark.x, mark.z); if (!inside(px, py)) continue;
        // On the land map the well and the church share a few pixels: name the village once instead.
        if (!villageScale && (mark.id === "well" || mark.id === "church")) { if (mark.id === "church") { c.fillStyle = "#fff4dc"; c.fillText("Bacúch", px, py - 6 * ratio); c.fillStyle = "#f5c26b"; c.beginPath(); c.arc(px, py, 3.2 * ratio, 0, Math.PI * 2); c.fill(); } continue; }
        c.fillStyle = '#f5c26b'; c.beginPath(); c.arc(px, py, 3.2 * ratio, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(0,0,0,.7)'; c.fillText(PLACE_NAMES[mark.id] ?? mark.id, px + ratio, py - 6 * ratio + ratio);
        c.fillStyle = '#fff4dc'; c.fillText(PLACE_NAMES[mark.id] ?? mark.id, px, py - 6 * ratio);
      }
      // Villagers.
      c.fillStyle = '#ffe28a';
      for (const p of view.villagerPoints()) { const [px, py] = toPixel(p.x, p.z); if (inside(px, py)) { c.beginPath(); c.arc(px, py, 1.8 * ratio, 0, Math.PI * 2); c.fill(); } }
      // The observer: the eagle, or the god camera.
      const snapshot = view.eagleSnapshot(), at = snapshot ? { x: snapshot.position[0], z: snapshot.position[2], yaw: snapshot.yaw } : view.cameraOnMap();
      const [px, py] = toPixel(at.x, at.z), angle = map.projection.headingOnMap(at.yaw);
      c.save(); c.translate(Math.max(6, Math.min(w - 6, px)), Math.max(6, Math.min(h - 6, py))); c.rotate(angle);
      c.fillStyle = snapshot ? '#ff8a1e' : '#7fd3ff'; c.strokeStyle = '#1a1208'; c.lineWidth = 1.5 * ratio;
      c.beginPath(); c.moveTo(0, -8 * ratio); c.lineTo(5.5 * ratio, 6 * ratio); c.lineTo(0, 3 * ratio); c.lineTo(-5.5 * ratio, 6 * ratio); c.closePath(); c.fill(); c.stroke();
      c.restore();
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [view, layer, ready, large]);
  // The village layer follows the observer when it is over the village, the land layer when it is far out.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const maps = view.eagleMaps(), snapshot = view.eagleSnapshot(), at = snapshot ? { x: snapshot.position[0], z: snapshot.position[2] } : view.cameraOnMap();
      const b = maps.village?.bounds; if (!b) return;
      const over = at.x > b.minX && at.x < b.maxX && at.z > b.minZ && at.z < b.maxZ;
      if (!over) setLayer('world');
    }, 600);
    return () => window.clearInterval(timer);
  }, [view, large]);

  function pick(event: React.MouseEvent<HTMLCanvasElement>): void {
    const maps = view.eagleMaps(), map = maps[layer] ?? maps.world; if (!map) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const { x, z } = map.projection.toWorld((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
    view.flyTo(x, z); if (large) onLarge(false);
  }

  if (!ready) return null;
  return <section className={`eagle-minimap${large ? ' is-large' : ''}${eagle ? ' is-eagle' : ''}`} data-ealdholt-minimap={layer} aria-label={EAGLE_COPY.mapTitle}>
    <header>
      <strong>{EAGLE_COPY.mapTitle}</strong>
      <span className="eagle-minimap-layers" role="group">
        <button type="button" aria-pressed={layer === 'village'} onClick={() => setLayer('village')}>Village</button>
        <button type="button" aria-pressed={layer === 'world'} onClick={() => setLayer('world')}>Land</button>
        <button type="button" data-nav aria-pressed={large} aria-label="Large map (M)" onClick={() => onLarge(!large)}>{large ? '×' : '⤢'}</button>
      </span>
    </header>
    <canvas ref={canvas} onClick={pick} title={EAGLE_COPY.mapHint} />
    <small>{EAGLE_COPY.mapHint}</small>
  </section>;
}

/** While flying: speed, height and the keys. */
export function EagleFlightPanel({ view }: { readonly view: FlightControls }) {
  const [reading, setReading] = useState<{ speed: number; altitude: number | null; view: string; autopilot: boolean } | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => { const s = view.eagleSnapshot(); setReading(s ? { speed: s.speed, altitude: s.altitude, view: s.view, autopilot: s.autopilot } : null); }, 200);
    return () => window.clearInterval(timer);
  }, [view]);
  if (!reading) return null;
  return <aside className="eagle-flight" data-ealdholt-eagle-flight aria-label={EAGLE_COPY.dockLabel}>
    <div className="eagle-flight-gauges">
      <span><b>{Math.round(reading.speed * 3.6)}</b> km/h</span>
      <span><b>{reading.altitude === null ? '—' : Math.round(reading.altitude)}</b> m up</span>
      {reading.autopilot && <span className="eagle-flight-autopilot">Gliding to the mark</span>}
    </div>
    <button type="button" className="eagle-flight-view" onClick={() => view.setEagleView(reading.view === 'third' ? 'first' : 'third')}>
      {reading.view === 'third' ? EAGLE_COPY.firstPerson : EAGLE_COPY.thirdPerson}
    </button>
    <dl>{EAGLE_COPY.desktopKeys.map(row => <div key={row.keys}><dt>{row.keys}</dt><dd>{row.action}</dd></div>)}</dl>
  </aside>;
}
