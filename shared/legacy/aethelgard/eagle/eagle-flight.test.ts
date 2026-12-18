import assert from 'node:assert/strict';
import test from 'node:test';
import { createEagleState, stepEagle, eagleForward, sampleEagleHeight, combinedEagleGround, createEagleMinimapProjection, eagleDestination,
  eaglePerches, EAGLE_FLIGHT, type EagleHeightField, type EagleWorld } from './eagle-flight';

const bounds = { minX: -500, maxX: 500, minZ: -500, maxZ: 500, ceiling: 400 };
const flat = (h = 0): EagleWorld => ({ bounds, ground: () => h });
const fly = (state: ReturnType<typeof createEagleState>, input: Parameters<typeof stepEagle>[1], world: EagleWorld, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) state = stepEagle(state, input, world, 1 / 60);
  return state;
};

test('the eagle flies forward along its heading at cruise speed and holds it', () => {
  const s = fly(createEagleState([0, 50, 0], 0), { throttle: 0, turn: 0, climb: 0 }, flat(), 2);
  assert.ok(Math.abs(s.position[0]) < 1e-6);
  assert.ok(s.position[2] > 35 && s.position[2] < 45, `${s.position[2]} m in 2 s`);
  assert.ok(Math.abs(s.speed - EAGLE_FLIGHT.cruiseSpeed) < 0.5);
});

test('banking turns, climbing rises, throttle speeds up and boost is faster still', () => {
  const right = fly(createEagleState([0, 50, 0], 0), { throttle: 0, turn: 1, climb: 0 }, flat(), 1);
  assert.ok(right.yaw > 0.8 && right.roll > 0.5, 'banking right turns toward +x and dips the right wing');
  const up = fly(createEagleState([0, 50, 0], 0), { throttle: 0, turn: 0, climb: 1 }, flat(), 2);
  assert.ok(up.position[1] > 60);
  const fast = fly(createEagleState([0, 50, 0], 0), { throttle: 1, turn: 0, climb: 0 }, flat(), 4);
  const stoop = fly(createEagleState([0, 50, 0], 0), { throttle: 1, turn: 0, climb: 0, boost: true }, flat(), 6);
  assert.ok(fast.speed > 40 && stoop.speed > fast.speed);
});

test('it never goes under the ground or treetops, above the ceiling, or off the map', () => {
  const dive = fly(createEagleState([0, 30, 0], 0), { throttle: 1, turn: 0, climb: -1, boost: true }, flat(12), 5);
  assert.ok(dive.position[1] >= 12 + EAGLE_FLIGHT.clearance - 1e-9);
  const soar = fly(createEagleState([0, 300, 0], 0), { throttle: 0, turn: 0, climb: 1 }, flat(), 20);
  assert.ok(soar.position[1] <= bounds.ceiling);
  let s = createEagleState([0, 50, 400], 0), turned = false;
  for (let i = 0; i < 60 * 40; i++) {
    s = stepEagle(s, { throttle: 1, turn: 0, climb: 0 }, flat(), 1 / 60);
    assert.ok(s.position[0] >= bounds.minX && s.position[0] <= bounds.maxX && s.position[2] >= bounds.minZ && s.position[2] <= bounds.maxZ);
    turned ||= Math.abs(s.yaw) > 2.5;
  }
  assert.ok(turned, 'the edge turned it back toward the middle');
});

test('wings work when climbing and glide in a dive', () => {
  const climb = fly(createEagleState([0, 50, 0], 0), { throttle: 0, turn: 0, climb: 1 }, flat(), 2);
  const dive = fly(createEagleState([0, 300, 0], 0), { throttle: 0, turn: 0, climb: -1 }, flat(), 2);
  assert.ok(climb.flapEffort > 0.8 && dive.flapEffort < 0.2);
  assert.deepEqual(eagleForward(0, 0).map(v => Math.round(v * 1e9) / 1e9), [0, 0, 1]);
});

test('height fields give the highest nearby surface; the finer field wins inside its bounds', () => {
  const coarse: EagleHeightField = { bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 }, width: 3, height: 3, heights: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]) };
  assert.equal(sampleEagleHeight(coarse, 0, 0), 9);
  assert.equal(sampleEagleHeight(coarse, -100, -100), 5);
  assert.equal(sampleEagleHeight(coarse, 500, 0), null);
  const fine: EagleHeightField = { bounds: { minX: -10, maxX: 10, minZ: -10, maxZ: 10 }, width: 2, height: 2, heights: new Float32Array([NaN, 20, 21, NaN]) };
  const ground = combinedEagleGround([fine, coarse]);
  assert.equal(ground(0, 0), 21);
  assert.equal(ground(50, 50), 9);
});

test('the minimap maps both ways, points the arrow along the heading and sends the eagle above a clicked spot', () => {
  const map = createEagleMinimapProjection({ minX: 0, maxX: 200, minZ: 100, maxZ: 300 });
  assert.deepEqual(map.toMap(50, 150), { u: 0.25, v: 0.25 });
  assert.deepEqual(map.toWorld(0.25, 0.25), { x: 50, z: 150 });
  assert.ok(Math.abs(map.headingOnMap(Math.PI)) < 1e-9, 'facing -z points the arrow up');
  assert.ok(Math.abs(map.headingOnMap(Math.PI / 2) - Math.PI / 2) < 1e-9, 'facing +x points it right');
  const dest = eagleDestination([0, 80, 0], { x: 100, z: 0 }, () => 10);
  assert.deepEqual(dest.position, [100, 70, 0]);
  assert.ok(Math.abs(dest.yaw - Math.PI / 2) < 1e-9);
});

test('seated perches look at the village from above each landmark', () => {
  const perches = eaglePerches([{ id: 'temple-ruins', x: 300, z: 0, ground: 20 }], { x: 0, z: 0, ground: 2 });
  assert.deepEqual(perches.map(p => p.id), ['village', 'temple-ruins']);
  const temple = perches[1];
  assert.ok(temple.position[0] > 300 && temple.position[1] === 65, 'just beyond the landmark, 45 m up');
  assert.deepEqual(temple.target, [0, 6, 0]);
});
