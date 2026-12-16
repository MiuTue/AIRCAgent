import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { findPath } from '../js/scene/wayfinding.js';

const catalog = JSON.parse(readFileSync(new URL('../../BE/data/airc.json', import.meta.url)));
const { scene, exhibits } = catalog;
const floor = ([x, , z]) => [x, z];
const radius = 0.27;
const solids = [
  ...scene.fixtures.map(({ position, size_m }) => [...floor(position), size_m[0] / 2, size_m[2] / 2]),
  ...scene.walls.map(({ from_xz: [x1, z1], to_xz: [x2, z2] }) => [
    (x1 + x2) / 2, (z1 + z2) / 2,
    (Math.abs(x2 - x1) || scene.wall_thickness_m) / 2,
    (Math.abs(z2 - z1) || scene.wall_thickness_m) / 2,
  ]),
  ...exhibits.map(({ display }) => {
    const [w, , d] = display.size_m;
    return [...floor(display.position), ...(display.front_xz[0] ? [d / 2, w / 2] : [w / 2, d / 2])];
  }),
];

function blocked(x, z) {
  return !scene.rooms.some(({ min_xz: [x1, z1], max_xz: [x2, z2] }) => x1 <= x && x <= x2 && z1 <= z && z <= z2)
    || solids.some(([sx, sz, halfX, halfZ]) => (
      Math.hypot(Math.max(Math.abs(x - sx) - halfX, 0), Math.max(Math.abs(z - sz) - halfZ, 0)) < radius
    ));
}

test('each room connects to the lobby and its signs face the approach', () => {
  assert.equal(new Set(exhibits.map((point) => point.room_id)).size, 4);
  for (const point of exhibits) {
    const entry = scene.portals.find((portal) => portal.room_ids.includes(point.room_id));
    assert.ok(entry.room_ids.includes('lobby'));
    assert.deepEqual(entry.front_xz, point.display.front_xz);
    const [x, z] = floor(point.display.position);
    const [ax, az] = floor(point.display.approach_floor_position);
    const [fx, fz] = point.display.front_xz;
    assert.ok((ax - x) * fx + (az - z) * fz > 0);
  }
});

test('the player can walk between every pair of rooms around fixtures and walls', () => {
  const places = [floor(scene.spawn.floor_position), ...exhibits.map(({ display }) => floor(display.approach_floor_position))];
  for (const origin of places) {
    for (const target of places.filter((point) => point !== origin)) {
      const path = findPath(origin, target, blocked);
      assert.deepEqual(path.at(-1), target);
      let from = origin;
      for (const to of path) {
        const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
        const samples = Math.max(1, Math.ceil(distance / 0.08));
        for (let index = 0; index <= samples; index += 1) {
          const fraction = index / samples;
          assert.equal(
            blocked(from[0] + (to[0] - from[0]) * fraction, from[1] + (to[1] - from[1]) * fraction),
            false, `Blocked segment ${from} → ${to}, route ${origin} → ${target}`,
          );
        }
        from = to;
      }
    }
  }
});
