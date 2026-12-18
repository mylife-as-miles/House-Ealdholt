/** The observer's eagle form, shared by Desktop (free flight) and Native (seated perches). Pure and deterministic:
 * the caller supplies input, elapsed seconds, the map's bounds and its ground; this returns the next flight state.
 *
 * World frame: metres, y up, the same frame as the village camera. Yaw 0 looks toward +z; positive yaw turns toward +x.
 */

export type EaglePoint = readonly [number, number, number];
export interface EagleState {
  readonly position: EaglePoint;
  readonly yaw: number;
  readonly pitch: number;
  /** Visual bank, radians; positive dips the right wing. */
  readonly roll: number;
  readonly speed: number;
  /** Wingbeat phase in radians and how hard the wings work (0 glide, 1 full flap). */
  readonly flapPhase: number;
  readonly flapEffort: number;
}
export interface EagleInput {
  /** -1 slow down … +1 speed up. */
  readonly throttle: number;
  /** -1 bank left … +1 bank right. */
  readonly turn: number;
  /** -1 dive … +1 climb. */
  readonly climb: number;
  /** Mouse look this step, radians. */
  readonly yawDelta?: number;
  readonly pitchDelta?: number;
  readonly boost?: boolean;
}
export interface EagleBounds { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number; readonly ceiling: number }
export interface EagleWorld {
  readonly bounds: EagleBounds;
  /** Highest ground or canopy under (x, z), or null where unknown. */
  ground(x: number, z: number): number | null;
}

export const EAGLE_FLIGHT = Object.freeze({
  minSpeed: 6, cruiseSpeed: 20, maxSpeed: 46, boostSpeed: 72,
  acceleration: 14, turnRate: 1.15, pitchRate: 0.9, maxPitch: 1.05, maxRoll: 0.75,
  /** Keep this far above ground and treetops; the edge margin turns the bird back inside the map. */
  clearance: 4, edgeMargin: 40,
  /** Climbing trades speed for height, diving the reverse (m/s² per unit of sin(pitch)). */
  gravity: 9,
});

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const unit = (v: number) => clamp(Number.isFinite(v) ? v : 0, -1, 1);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function createEagleState(position: EaglePoint, yaw = 0, speed: number = EAGLE_FLIGHT.cruiseSpeed): EagleState {
  return Object.freeze({ position: Object.freeze([...position]) as EaglePoint, yaw: wrap(yaw), pitch: 0, roll: 0, speed, flapPhase: 0, flapEffort: 1 });
}

/** Unit forward vector of a yaw and pitch. */
export function eagleForward(yaw: number, pitch: number): EaglePoint {
  const c = Math.cos(pitch);
  return [Math.sin(yaw) * c, Math.sin(pitch), Math.cos(yaw) * c];
}

/** One flight step. Never leaves the map, never goes below the ground plus clearance, never above the ceiling. */
export function stepEagle(state: EagleState, input: EagleInput, world: EagleWorld, dt: number): EagleState {
  const F = EAGLE_FLIGHT, step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
  if (step === 0) return state;
  const throttle = unit(input.throttle), turn = unit(input.turn), climb = unit(input.climb);
  const top = input.boost ? F.boostSpeed : F.maxSpeed;
  // Attitude: banking turns the bird, climb input and the mouse lift or drop the nose.
  let yaw = state.yaw + (turn * F.turnRate * step) + (input.yawDelta ?? 0);
  let pitch = clamp(state.pitch + climb * F.pitchRate * step + (input.pitchDelta ?? 0), -F.maxPitch, F.maxPitch);
  if (climb === 0 && !input.pitchDelta) pitch *= Math.exp(-1.2 * step); // levels off when let go
  const roll = state.roll + (turn * F.maxRoll - state.roll) * Math.min(1, 6 * step);
  // Speed: throttle, plus gravity along the flight path.
  const wanted = throttle > 0 ? top : throttle < 0 ? F.minSpeed : Math.max(F.cruiseSpeed, Math.min(state.speed, top));
  let speed = state.speed + clamp(wanted - state.speed, -F.acceleration * step, F.acceleration * step) - Math.sin(pitch) * F.gravity * step;
  speed = clamp(speed, F.minSpeed, input.boost ? F.boostSpeed : F.maxSpeed * 1.25);
  const forward = eagleForward(yaw, pitch);
  let x = state.position[0] + forward[0] * speed * step;
  let y = state.position[1] + forward[1] * speed * step;
  let z = state.position[2] + forward[2] * speed * step;
  // The edge of the world turns the bird back toward the middle instead of a wall.
  const b = world.bounds, m = F.edgeMargin;
  if (x < b.minX + m || x > b.maxX - m || z < b.minZ + m || z > b.maxZ - m) {
    const home = Math.atan2((b.minX + b.maxX) / 2 - x, (b.minZ + b.maxZ) / 2 - z);
    yaw += clamp(wrap(home - yaw), -F.turnRate * 1.5 * step, F.turnRate * 1.5 * step);
  }
  x = clamp(x, b.minX, b.maxX); z = clamp(z, b.minZ, b.maxZ);
  // Never through the ground or the treetops; level the nose when skimming them.
  const ground = world.ground(x, z);
  const floor = (ground ?? -Infinity) + F.clearance;
  if (y < floor) { y = floor; if (pitch < 0) pitch *= 0.4; }
  if (y > b.ceiling) { y = b.ceiling; if (pitch > 0) pitch *= 0.4; }
  // Wings work when climbing, speeding up or slow; glide when diving or cruising fast.
  const effort = clamp(0.25 + Math.max(0, climb) * 0.7 + Math.max(0, throttle) * 0.5 + (speed < F.cruiseSpeed * 0.7 ? 0.5 : 0) - Math.max(0, -climb) * 0.6, 0, 1);
  const flapEffort = state.flapEffort + (effort - state.flapEffort) * Math.min(1, 3 * step);
  const flapPhase = (state.flapPhase + step * (5 + 4 * flapEffort) * (flapEffort > 0.05 ? 1 : 0.15)) % (Math.PI * 2);
  return Object.freeze({ position: Object.freeze([x, y, z]) as EaglePoint, yaw: wrap(yaw), pitch, roll, speed, flapPhase, flapEffort });
}

/** A top-down height field (from an overhead depth capture): the highest surface in each cell, metres. */
export interface EagleHeightField {
  readonly bounds: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
  readonly width: number; readonly height: number;
  /** Row-major, row 0 at minZ; NaN where nothing was rendered. */
  readonly heights: Float32Array;
}

/** Highest ground in the 3×3 cells around (x, z), so a fast bird never clips a peak between samples. */
export function sampleEagleHeight(field: EagleHeightField, x: number, z: number): number | null {
  const { bounds: b, width, height, heights } = field;
  if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return null;
  const cx = Math.round((x - b.minX) / (b.maxX - b.minX) * (width - 1)), cz = Math.round((z - b.minZ) / (b.maxZ - b.minZ) * (height - 1));
  let top = -Infinity;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const ix = clamp(cx + dx, 0, width - 1), iz = clamp(cz + dz, 0, height - 1), h = heights[iz * width + ix];
    if (Number.isFinite(h) && h > top) top = h;
  }
  return Number.isFinite(top) ? top : null;
}

/** Ground from several height fields, finest first (the village close up, then the whole map). */
export function combinedEagleGround(fields: readonly (EagleHeightField | null)[]): (x: number, z: number) => number | null {
  return (x, z) => {
    for (const field of fields) { if (!field) continue; const h = sampleEagleHeight(field, x, z); if (h !== null) return h; }
    return null;
  };
}

/** World ↔ minimap. The map is drawn north-up with minZ at the top edge, as the overhead capture renders it. */
export interface EagleMinimapProjection {
  toMap(x: number, z: number): { readonly u: number; readonly v: number };
  toWorld(u: number, v: number): { readonly x: number; readonly z: number };
  /** Screen rotation for a heading arrow, radians clockwise from map-up. */
  headingOnMap(yaw: number): number;
}
export function createEagleMinimapProjection(bounds: EagleHeightField['bounds']): EagleMinimapProjection {
  const w = bounds.maxX - bounds.minX, h = bounds.maxZ - bounds.minZ;
  if (!(w > 0) || !(h > 0)) throw Error('Minimap bounds must have area.');
  return {
    toMap: (x, z) => ({ u: (x - bounds.minX) / w, v: (z - bounds.minZ) / h }),
    toWorld: (u, v) => ({ x: bounds.minX + clamp(u, 0, 1) * w, z: bounds.minZ + clamp(v, 0, 1) * h }),
    // Map up is -z; yaw 0 faces +z (map down), yaw +π/2 faces +x (map right).
    headingOnMap: yaw => wrap(Math.PI - yaw),
  };
}

/** Where to glide for a minimap click: the clicked point, high enough to see it, approached from the current side. */
export function eagleDestination(from: EaglePoint, to: { readonly x: number; readonly z: number }, ground: (x: number, z: number) => number | null,
  altitudeAboveGround = 60): { readonly position: EaglePoint; readonly yaw: number } {
  const g = ground(to.x, to.z) ?? from[1] - altitudeAboveGround;
  const yaw = Math.atan2(to.x - from[0], to.z - from[2]);
  return { position: [to.x, g + altitudeAboveGround, to.z], yaw: Number.isFinite(yaw) ? yaw : 0 };
}

/** High perches for the seated (Native) eagle's-eye view: the village overview, then each landmark, each
 * looking toward the village. A perch is a viewpoint, never a place to walk to. */
export interface EaglePerch { readonly id: string; readonly position: EaglePoint; readonly target: EaglePoint }
export function eaglePerches(landmarks: readonly { readonly id: string; readonly x: number; readonly z: number; readonly ground: number }[],
  village: { readonly x: number; readonly z: number; readonly ground: number }): readonly EaglePerch[] {
  const perch = (id: string, x: number, z: number, ground: number, rise: number): EaglePerch => {
    const back = Math.atan2(x - village.x, z - village.z), out = 18;
    return { id, position: [x + Math.sin(back) * out, ground + rise, z + Math.cos(back) * out], target: [village.x, village.ground + 4, village.z] };
  };
  const overview: EaglePerch = { id: 'village', position: [village.x, village.ground + 90, village.z + 70], target: [village.x, village.ground, village.z] };
  return [overview, ...landmarks.map(l => perch(l.id, l.x, l.z, l.ground, 45))];
}
