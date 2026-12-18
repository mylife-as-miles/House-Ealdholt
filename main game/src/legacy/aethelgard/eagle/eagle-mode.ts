/**
 * The observer's eagle form on Desktop: free flight over the whole loaded map, a follow or first-person camera, and
 * the map for the minimap. The flight itself is shared and pure (shared/legacy/aethelgard/eagle/eagle-flight.ts).
 *
 * The eagle is built here from simple shapes (no downloaded model): a golden eagle with a working wingbeat and glide.
 * Bacúch supplies its own procedural elevation and instance data.
 */
import {
  BoxGeometry, Color, DoubleSide, ConeGeometry, Group, Mesh, MeshStandardMaterial,
  PerspectiveCamera, Scene, SphereGeometry, Vector3,

} from 'three';
import {
  combinedEagleGround, createEagleState, eagleDestination, eagleForward, stepEagle,
  type EagleBounds, type EagleHeightField, type EagleInput, type EagleMinimapProjection, type EagleState,
} from '../../../../../shared/legacy/aethelgard/eagle/eagle-flight';

export type EagleView = 'third' | 'first';
export interface EagleMapLayer { readonly canvas: HTMLCanvasElement; readonly bounds: EagleHeightField['bounds']; readonly projection: EagleMinimapProjection }
export interface EagleSnapshot {
  readonly position: readonly [number, number, number]; readonly yaw: number; readonly speed: number;
  readonly altitude: number | null; readonly view: EagleView; readonly autopilot: boolean;
}
interface CaptureBounds { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number; readonly minY: number; readonly maxY: number }
export interface EagleModeHost {
  capture(bounds:CaptureBounds, size:number): {field:EagleHeightField;map:EagleMapLayer};
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  /** The canvas that captures the mouse while flying. */
  readonly canvas: HTMLElement;
  /** The whole loaded map (village, river valley and regional world), world metres. */
  worldBounds(): CaptureBounds;
  /** The village itself, captured finer for low flight between the houses. */
  villageBounds(): CaptureBounds;
  requestRender(): void;
  /** Called when the player asks to leave eagle form (the G key). */
  onRequestGodMode(): void;
  /** Called when the large map is toggled (the M key). */
  onToggleMap(): void;
}

// ---- the bird ----------------------------------------------------------------------------------------------------

/** A golden eagle in simple shapes, about 2.3 m across the wings, facing +z. */
export function createEagleModel() {
  const object = new Group(); object.name = 'observer-eagle';
  const brown = new MeshStandardMaterial({ color: new Color('#5b3b1f'), roughness: 0.85 });
  const dark = new MeshStandardMaterial({ color: new Color('#2e1f12'), roughness: 0.9, side: DoubleSide });
  const gold = new MeshStandardMaterial({ color: new Color('#a8742e'), roughness: 0.8 });
  const beakMaterial = new MeshStandardMaterial({ color: new Color('#e2b23a'), roughness: 0.5 });
  const body = new Mesh(new SphereGeometry(1, 16, 12), brown); body.scale.set(0.2, 0.18, 0.55); object.add(body);
  const head = new Mesh(new SphereGeometry(0.13, 14, 10), gold); head.position.set(0, 0.09, 0.52); object.add(head);
  const beak = new Mesh(new ConeGeometry(0.045, 0.15, 10), beakMaterial); beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.06, 0.68); object.add(beak);
  const tail = new Mesh(new BoxGeometry(0.34, 0.025, 0.34), dark); tail.position.set(0, 0, -0.68); object.add(tail);
  const wings: { shoulder: Group; elbow: Group; side: 1 | -1 }[] = [];
  for (const side of [1, -1] as const) {
    const shoulder = new Group(); shoulder.position.set(0.14 * side, 0.06, 0.06); object.add(shoulder);
    const inner = new Mesh(new BoxGeometry(0.56, 0.04, 0.4), brown); inner.position.set(0.28 * side, 0, 0); shoulder.add(inner);
    const elbow = new Group(); elbow.position.set(0.56 * side, 0, 0); shoulder.add(elbow);
    const outer = new Mesh(new BoxGeometry(0.62, 0.03, 0.3), dark); outer.position.set(0.31 * side, 0, -0.03); elbow.add(outer);
    // Splayed primaries at the tip, the eagle's silhouette.
    for (let i = 0; i < 4; i++) {
      const feather = new Mesh(new BoxGeometry(0.2, 0.012, 0.05), dark);
      feather.position.set((0.68 + 0.04 * i) * side, 0, 0.06 - i * 0.075); feather.rotation.y = -side * (0.15 * i - 0.2); elbow.add(feather);
    }
    wings.push({ shoulder, elbow, side });
  }
  object.scale.setScalar(1.35);
  object.traverse(child => { if ((child as Mesh).isMesh) { (child as Mesh).castShadow = true; (child as Mesh).receiveShadow = false; } });
  return {
    object,
    pose(state: EagleState): void {
      object.position.set(state.position[0], state.position[1], state.position[2]);
      object.rotation.set(-state.pitch, state.yaw, state.roll, 'YXZ');
      const beat = Math.sin(state.flapPhase) * 0.7 * state.flapEffort, glide = 0.1 * (1 - state.flapEffort);
      for (const wing of wings) {
        wing.shoulder.rotation.z = wing.side * (beat + glide);
        wing.elbow.rotation.z = wing.side * (Math.sin(state.flapPhase - 0.6) * 0.35 * state.flapEffort);
      }
    },
    dispose(): void { object.traverse(child => { const mesh = child as Mesh; if (mesh.isMesh) mesh.geometry.dispose(); }); for (const m of [brown, dark, gold, beakMaterial]) m.dispose(); },
  };
}

/** The map's picture, painted from its height field: an elevation tint under a hillshade lit from the north-west,
 * so hills, roofs and tree crowns read as relief. Painted here rather than rendered: a picture rendered into a target
 * builds every material's program again (three.js gives render targets their own, untoned variants), which froze
 * the village for half a minute while it loaded. */
export function paintEagleRelief(field: EagleHeightField): Uint8ClampedArray {
  const { width, height, heights, bounds } = field;
  const out = new Uint8ClampedArray(width * height * 4);
  let low = Infinity, high = -Infinity;
  for (const value of heights) if (Number.isFinite(value)) { if (value < low) low = value; if (value > high) high = value; }
  const span = Math.max(1, high - low), stepX = (bounds.maxX - bounds.minX) / width, stepZ = (bounds.maxZ - bounds.minZ) / height;
  // Lowland green, upland olive, high stone, snow.
  const ramp = [[0, 58, 84, 46], [0.35, 92, 104, 62], [0.7, 128, 120, 102], [1, 226, 230, 232]] as const;
  const light = [-0.52, 0.72, -0.46], norm = Math.hypot(light[0], light[1], light[2]);
  const at = (x: number, y: number, fallback: number) => { const value = heights[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))]; return Number.isFinite(value) ? value : fallback; };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, h = heights[i], o = i * 4;
    if (!Number.isFinite(h)) { out[o] = 0x1b; out[o + 1] = 0x24; out[o + 2] = 0x18; out[o + 3] = 255; continue; }
    const dx = (at(x + 1, y, h) - at(x - 1, y, h)) / (2 * stepX), dz = (at(x, y + 1, h) - at(x, y - 1, h)) / (2 * stepZ);
    const length = Math.hypot(dx, 1, dz), shade = Math.max(0, (-dx * light[0] + light[1] - dz * light[2]) / (length * norm));
    const t = (h - low) / span;
    let k = 1; while (k < ramp.length - 1 && t > ramp[k][0]) k++;
    const a = ramp[k - 1], b = ramp[k], f = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0] || 1))), lit = 0.42 + 0.78 * shade;
    out[o] = (a[1] + (b[1] - a[1]) * f) * lit; out[o + 1] = (a[2] + (b[2] - a[2]) * f) * lit; out[o + 2] = (a[3] + (b[3] - a[3]) * f) * lit; out[o + 3] = 255;
  }
  return out;
}

/** Renders the map's heights from straight above (one plain program for everything), and paints its picture from them. */
// ---- the controller ----------------------------------------------------------------------------------------------

const KEYS = { throttleUp: ['KeyW', 'ArrowUp'], throttleDown: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  climb: ['Space'], dive: ['KeyC', 'ControlLeft'], boost: ['ShiftLeft', 'ShiftRight'] } as const;

export function createEaldholtEagleMode(host: EagleModeHost) {
  const model = createEagleModel();
  const pressed = new Set<string>();
  let state: EagleState | null = null, view: EagleView = 'third', fields: EagleHeightField[] = [];
  let world: EagleMapLayer | null = null, village: EagleMapLayer | null = null, bounds: EagleBounds | null = null;
  let ground: (x: number, z: number) => number | null = () => null;
  let mouseX = 0, mouseY = 0, autopilot: { x: number; y: number; z: number } | null = null;
  const camPosition = new Vector3(), camTarget = new Vector3(), wantedPosition = new Vector3(), wantedTarget = new Vector3();

  const typing = (event: KeyboardEvent) => { const t = event.target as HTMLElement | null; return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); };
  function keydown(event: KeyboardEvent): void {
    if (!state || typing(event) || event.metaKey) return;
    // Capture before the valley's walk controls and its own M shortcut.
    if (['KeyV','KeyM','KeyG'].includes(event.code)) {
      event.stopImmediatePropagation();
      if(event.repeat)return;
    }
    if (event.code === 'KeyV') { view = view === 'third' ? 'first' : 'third'; model.object.visible = view === 'third'; event.preventDefault(); return; }
    if (event.code === 'KeyG') { host.onRequestGodMode(); event.preventDefault(); return; }
    if (event.code === 'KeyM') { host.onToggleMap(); event.preventDefault(); return; }
    if (Object.values(KEYS).some(list => (list as readonly string[]).includes(event.code))) { event.stopImmediatePropagation(); pressed.add(event.code); autopilot = null; event.preventDefault(); }
  }
  function keyup(event: KeyboardEvent): void { pressed.delete(event.code); }
  function blur(): void { pressed.clear(); }
  function mousemove(event: MouseEvent): void { if (state && document.pointerLockElement === host.canvas) { mouseX += event.movementX; mouseY += event.movementY; autopilot = null; } }
  function capture(): void { if (state && document.pointerLockElement !== host.canvas) host.canvas.requestPointerLock?.(); }

  const down = (list: readonly string[]) => list.some(code => pressed.has(code));
  function readInput(): EagleInput {
    const input: EagleInput = {
      throttle: (down(KEYS.throttleUp) ? 1 : 0) - (down(KEYS.throttleDown) ? 1 : 0),
      turn: (down(KEYS.right) ? 1 : 0) - (down(KEYS.left) ? 1 : 0),
      climb: (down(KEYS.climb) ? 1 : 0) - (down(KEYS.dive) ? 1 : 0),
      yawDelta: mouseX * 0.0025, pitchDelta: -mouseY * 0.002, boost: down(KEYS.boost),
    };
    mouseX = 0; mouseY = 0;
    if (!autopilot || !state) return input;
    // Autopilot to a map click: steer toward it, hold its altitude, slow on arrival.
    const dx = autopilot.x - state.position[0], dz = autopilot.z - state.position[2], distance = Math.hypot(dx, dz);
    if (distance < 25) { autopilot = null; return input; }
    const error = Math.atan2(Math.sin(Math.atan2(dx, dz) - state.yaw), Math.cos(Math.atan2(dx, dz) - state.yaw));
    return { throttle: distance > 250 ? 1 : 0, turn: Math.max(-1, Math.min(1, error * 2)), climb: Math.max(-1, Math.min(1, (autopilot.y - state.position[1]) / 25)), boost: distance > 900 };
  }

  function placeCamera(dt: number, snap: boolean): void {
    if (!state) return;
    const p = state.position, forward = eagleForward(state.yaw, state.pitch * 0.5), look = eagleForward(state.yaw, state.pitch);
    if (view === 'third') {
      wantedPosition.set(p[0] - forward[0] * 8.5, p[1] - forward[1] * 8.5 + 2.4, p[2] - forward[2] * 8.5);
      wantedTarget.set(p[0] + look[0] * 5, p[1] + look[1] * 5 + 0.6, p[2] + look[2] * 5);
    } else {
      wantedPosition.set(p[0] + look[0] * 0.9, p[1] + 0.15, p[2] + look[2] * 0.9);
      wantedTarget.set(p[0] + look[0] * 20, p[1] + look[1] * 20, p[2] + look[2] * 20);
    }
    const follow = snap ? 1 : 1 - Math.exp(-(view === 'third' ? 7 : 20) * dt);
    camPosition.lerp(wantedPosition, follow); camTarget.lerp(wantedTarget, follow);
    // The camera never dips into the ground behind a low-flying bird.
    const floor = (ground(camPosition.x, camPosition.z) ?? -Infinity) + 1.2;
    if (camPosition.y < floor) camPosition.y = floor;
    host.camera.position.copy(camPosition); host.camera.up.set(0, 1, 0); host.camera.lookAt(camTarget);
  }

  return {
    get active(): boolean { return state !== null; },
    get view(): EagleView { return view; },
    /** Takes wing from the current camera: captures the map from above (a moment's work), then flies from there. */
    /** Renders the map from above once (its picture and heights); later calls reuse it unless refresh is set. */
    ensureMaps(refresh = false): void {
      if (world && !refresh) return;
      const w = host.worldBounds(), v = host.villageBounds();
      const whole = host.capture(w, 448);
      const near = host.capture(v, 320);
      fields = [near.field, whole.field]; world = whole.map; village = near.map;
      ground = combinedEagleGround(fields);
      bounds = { minX: w.minX, maxX: w.maxX, minZ: w.minZ, maxZ: w.maxZ, ceiling: Math.min(w.maxY, 1400) };
    },
    start(from: { readonly position: Vector3; readonly target: Vector3 }): void {
      this.ensureMaps();
      const yaw = Math.atan2(from.target.x - from.position.x, from.target.z - from.position.z);
      const start = new Vector3().lerpVectors(from.target, from.position, 0.35);
      const floor = (ground(start.x, start.z) ?? start.y) + 18;
      state = createEagleState([start.x, Math.max(start.y, floor), start.z], Number.isFinite(yaw) ? yaw : 0);
      host.scene.add(model.object); model.object.visible = view === 'third'; model.pose(state);
      camPosition.copy(host.camera.position); camTarget.copy(from.target);
      window.addEventListener('keydown', keydown, true); window.addEventListener('keyup', keyup); window.addEventListener('blur', blur);
      document.addEventListener('mousemove', mousemove); host.canvas.addEventListener('click', capture);
      host.requestRender();
    },
    /** Leaves eagle form; returns a god-mode pose over where the eagle was, for the observer camera to glide to. */
    stop(): { readonly position: Vector3; readonly target: Vector3 } | null {
      if (!state) return null;
      const p = state.position, g = ground(p[0], p[2]) ?? p[1] - 30;
      const target = new Vector3(p[0], g, p[2]);
      const back = eagleForward(state.yaw, 0), lift = Math.max(35, Math.min(160, p[1] - g + 25));
      const position = new Vector3(p[0] - back[0] * lift * 0.8, g + lift, p[2] - back[2] * lift * 0.8);
      state = null; autopilot = null; pressed.clear();
      model.object.removeFromParent();
      window.removeEventListener('keydown', keydown, true); window.removeEventListener('keyup', keyup); window.removeEventListener('blur', blur);
      document.removeEventListener('mousemove', mousemove); host.canvas.removeEventListener('click', capture);
      if (document.pointerLockElement === host.canvas) document.exitPointerLock?.();
      return { position, target };
    },
    /** One frame of flight; places the bird and the camera. Returns the point the camera looks at. */
    update(dt: number): Vector3 | null {
      if (!state || !bounds) return null;
      const first = camPosition.lengthSq() === 0;
      state = stepEagle(state, readInput(), { bounds, ground }, dt);
      model.pose(state); placeCamera(dt, first);
      return camTarget;
    },
    setView(next: EagleView): void { view = next; model.object.visible = state !== null && view === 'third'; },
    /** Glides to a point picked on the map, 60 m above its ground. */
    flyTo(x: number, z: number): void {
      if (!state) return;
      const destination = eagleDestination(state.position, { x, z }, ground);
      autopilot = { x: destination.position[0], y: destination.position[1], z: destination.position[2] };
    },
    groundAt: (x: number, z: number) => ground(x, z),
    get maps(): { readonly world: EagleMapLayer | null; readonly village: EagleMapLayer | null } { return { world, village }; },
    get snapshot(): EagleSnapshot | null {
      if (!state) return null;
      const g = ground(state.position[0], state.position[2]);
      return { position: state.position, yaw: state.yaw, speed: state.speed, altitude: g === null ? null : state.position[1] - g, view, autopilot: autopilot !== null };
    },
    dispose(): void { if (state) this.stop(); model.dispose(); },
  };
}
export type EaldholtEagleMode = ReturnType<typeof createEaldholtEagleMode>;
