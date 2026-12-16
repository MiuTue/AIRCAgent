const CELL = 0.34;
const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

function visible(start, target, blocked) {
  const [dx, dz] = [target[0] - start[0], target[1] - start[1]];
  const checks = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.025));
  for (let step = 1; step <= checks; step += 1) {
    if (blocked(start[0] + dx * step / checks, start[1] + dz * step / checks)) return false;
  }
  return true;
}

export function findPath(start, target, blocked) {
  if (visible(start, target, blocked)) return [target];
  const key = (x, z) => `${x},${z}`;
  const world = (x, z) => [start[0] + x * CELL, start[1] + z * CELL];
  const initial = { x: 0, z: 0, cost: 0, total: 0, previous: null };
  const pending = [initial];
  const cheapest = new Map([[key(0, 0), 0]]);
  while (pending.length) {
    const best = pending.reduce((bestIndex, node, index) => node.total < pending[bestIndex].total ? index : bestIndex, 0);
    const current = pending.splice(best, 1)[0];
    if (current.cost !== cheapest.get(key(current.x, current.z))) continue;
    const position = world(current.x, current.z);
    if (visible(position, target, blocked)) {
      const trail = [target];
      for (let node = current; node.previous; node = node.previous) trail.unshift(world(node.x, node.z));
      const steps = [];
      let from = start;
      while (trail.length) {
        let far = trail.length - 1;
        while (far > 0 && !visible(from, trail[far], blocked)) far -= 1;
        from = trail[far];
        steps.push(from);
        trail.splice(0, far + 1);
      }
      return steps;
    }

    for (const [dx, dz] of DIRECTIONS) {
      const x = current.x + dx;
      const z = current.z + dz;
      const nextKey = key(x, z);
      const cost = current.cost + Math.hypot(dx, dz) * CELL;
      if (cost >= (cheapest.get(nextKey) ?? Infinity)) continue;
      const next = world(x, z);
      if (!visible(position, next, blocked)) continue;
      cheapest.set(nextKey, cost);
      pending.push({
        x, z, cost, previous: current,
        total: cost + Math.hypot(target[0] - next[0], target[1] - next[1]),
      });
    }
  }
  return [];
}
