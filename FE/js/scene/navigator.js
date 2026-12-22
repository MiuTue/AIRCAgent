import * as THREE from 'three';
import { buildGallery } from './gallery.js';
import { findPath } from './wayfinding.js';

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const PLAYER_RADIUS = 0.27;

export function mountGallery(viewport, catalog, { onPosition, onSelect, onInteract }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.xr.enabled = true;
  viewport.prepend(renderer.domElement);

  const world = new THREE.Scene();
  const gallery = buildGallery(world, catalog);
  const rig = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(68, 1, 0.055, 58);
  camera.rotation.order = 'YXZ';
  rig.add(camera);
  world.add(rig);
  const eyeHeight = gallery.layout.spawn.desktop_eye_height_m;
  const steps = [];
  const keys = new Set();
  const ray = new THREE.Raycaster();
  const forward = new THREE.Vector3();
  const strafe = new THREE.Vector3();
  const movement = new THREE.Vector3();
  const xrOrigin = new THREE.Vector3();
  let yaw = 0;
  let pitch = 0;
  let previousTime = 0;
  let pointer = null;
  let closedIds = new Set();
  let nextId = null;
  let destination = null;
  let xrUpdate = null;
  let xrActive = false;
  let lastPublish = 0;

  function roomAt(x, z) {
    return gallery.layout.rooms.find(({ min_xz: min, max_xz: max }) => (
      x >= min[0] && x <= max[0] && z >= min[1] && z <= max[1]
    ));
  }

  function location() {
    if (!xrActive) return rig.position;
    // Three.js updates this camera with the headset pose under the moving rig.
    return camera.getWorldPosition(xrOrigin);
  }

  function collides(x, z) {
    return !roomAt(x, z) || gallery.solids.some((solid) => {
      const dx = Math.max(Math.abs(x - solid.x) - solid.halfX, 0);
      const dz = Math.max(Math.abs(z - solid.z) - solid.halfZ, 0);
      return Math.hypot(dx, dz) < PLAYER_RADIUS;
    });
  }

  function moveBy(dx, dz) {
    const { x, z } = location();
    if (!collides(x + dx, z)) rig.position.x += dx;
    if (!collides(location().x, z + dz)) rig.position.z += dz;
  }

  function applyView() {
    rig.rotation.y = yaw;
    camera.rotation.x = pitch;
  }

  function reset() {
    steps.length = 0;
    const { floor_position: floor, look_at: lookAt } = gallery.layout.spawn;
    rig.position.set(...floor);
    camera.position.set(0, xrActive ? 0 : eyeHeight, 0);
    yaw = Math.atan2(floor[0] - lookAt[0], floor[2] - lookAt[2]);
    pitch = 0;
    applyView();
  }

  function setKey(code, down) {
    if (down) {
      steps.length = 0;
      keys.add(code);
    } else keys.delete(code);
  }

  function currentRoom() {
    const { x, z } = location();
    return roomAt(x, z);
  }

  function walkTo(exhibitId) {
    const exhibit = catalog.exhibits.find(({ id }) => id === exhibitId);
    if (!exhibit || closedIds.has(exhibitId) || xrActive) return;
    steps.length = 0;
    const [x, , z] = exhibit.display.approach_floor_position;
    destination = exhibitId;
    steps.push(...findPath([rig.position.x, rig.position.z], [x, z], collides));
  }

  function moveAutomatically(dt) {
    const [x, z] = steps[0];
    const dx = x - rig.position.x;
    const dz = z - rig.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.015) {
      steps.shift();
      if (!steps.length) {
        const exhibit = catalog.exhibits.find((point) => point.id === destination);
        if (exhibit) {
          const [px, , pz] = exhibit.display.position;
          yaw = Math.atan2(rig.position.x - px, rig.position.z - pz);
          pitch = 0;
          applyView();
        }
      }
      return;
    }
    const turn = Math.atan2(-dx, -dz) - yaw;
    yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 5);
    pitch *= 1 - Math.min(1, dt * 4);
    applyView();
    const travel = Math.min(distance, dt * 3.15);
    const prevX = rig.position.x;
    const prevZ = rig.position.z;
    moveBy(dx / distance * travel, dz / distance * travel);
    if (Math.hypot(rig.position.x - prevX, rig.position.z - prevZ) < travel * 0.08) steps.length = 0;
  }

  function moveIntent(side, ahead, dt) {
    if (!side && !ahead) return;
    camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();
    strafe.set(-forward.z, 0, forward.x);
    movement.copy(forward).multiplyScalar(ahead).addScaledVector(strafe, side);
    if (movement.lengthSq() > 1) movement.normalize();
    const speed = xrActive ? 1.7 : 2.75;
    moveBy(movement.x * dt * speed, movement.z * dt * speed);
  }

  function nearest() {
    const { x, z } = location();
    const room = currentRoom();
    let distance = 1.45;
    let closest = null;
    for (const point of catalog.exhibits) {
      if (point.room_id !== room?.id) continue;
      const [px, , pz] = point.display.approach_floor_position;
      const hit = Math.hypot(x - px, z - pz);
      if (hit < distance && !closedIds.has(point.id)) {
        closest = point.id;
        distance = hit;
      }
    }
    return closest;
  }

  function pickAt(event) {
    const bounds = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera({
      x: (event.clientX - bounds.left) / bounds.width * 2 - 1,
      y: -(event.clientY - bounds.top) / bounds.height * 2 + 1,
    }, camera);
    const hit = ray.intersectObjects(gallery.pickables, false)[0];
    if (hit) onSelect(hit.object.userData.exhibitId, nearest());
  }

  function setTour(next, closed = []) {
    if (nextId !== next || closed.includes(destination)) steps.length = 0;
    nextId = next;
    closedIds = new Set(closed);
    lastPosition = null;
    for (const [id, { ring, shelf, screen, accent }] of gallery.markers) {
      const blocked = closedIds.has(id);
      ring.material.color.set(blocked ? '#f58d88' : accent);
      ring.material.opacity = id === next ? 1 : 0.26;
      shelf.material.emissive.set(blocked ? '#9a3338' : accent);
      shelf.material.emissiveIntensity = id === next ? 1.75 : 0.4;
      screen.material.color.set(blocked ? '#e6a0a0' : 'white');
    }
  }

  function resize() {
    renderer.setSize(viewport.clientWidth, viewport.clientHeight, false);
    camera.aspect = viewport.clientWidth / Math.max(1, viewport.clientHeight);
    const fitLobby = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(46)) / camera.aspect));
    camera.fov = THREE.MathUtils.clamp(fitLobby, 67, 96);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(viewport);
  resize();
  reset();

  function keyHandler(event) {
    if (event.type === 'keydown' && (event.target.closest?.('input, select, textarea') || event.altKey || event.ctrlKey || event.metaKey)) return;
    if (MOVE_KEYS.has(event.code)) {
      event.preventDefault();
      setKey(event.code, event.type === 'keydown');
    }
    if (event.code === 'KeyE' && event.type === 'keydown' && !event.repeat) onInteract(nearest());
  }
  window.addEventListener('keydown', keyHandler);
  window.addEventListener('keyup', keyHandler);
  window.addEventListener('blur', () => keys.clear());
  renderer.domElement.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    viewport.focus({ preventScroll: true });
    steps.length = 0;
    renderer.domElement.setPointerCapture(event.pointerId);
    pointer = { x: event.clientX, y: event.clientY, travel: 0 };
  });
  renderer.domElement.addEventListener('pointermove', (event) => {
    if (!pointer) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer = { x: event.clientX, y: event.clientY, travel: pointer.travel + Math.hypot(dx, dy) };
    if (pointer.travel < 4) return;
    viewport.classList.add('dragging');
    yaw -= dx * 0.004;
    pitch = THREE.MathUtils.clamp(pitch - dy * 0.004, -1.12, 1.12);
    applyView();
  });
  renderer.domElement.addEventListener('pointerup', (event) => {
    if (pointer?.travel < 4) pickAt(event);
    pointer = null;
    viewport.classList.remove('dragging');
  });
  renderer.domElement.addEventListener('pointercancel', () => {
    pointer = null;
    viewport.classList.remove('dragging');
  });

  let lastPosition;
  renderer.setAnimationLoop((time) => {
    const dt = Math.min(0.05, Math.max(0, (time - previousTime) / 1000));
    previousTime = time;
    if (steps.length) moveAutomatically(dt);
    const side = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
    const ahead = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
    moveIntent(side, ahead, dt);
    if (xrActive) xrUpdate?.(dt);
    if (gallery.sculpture) {
      gallery.sculpture.rotation.y = time * 0.00036;
      gallery.sculpture.position.y = 1.55 + Math.sin(time * 0.0016) * 0.035;
    }
    if (time - lastPublish > 100) {
      const { x, z } = location();
      const room = currentRoom();
      const walking = Boolean(steps.length);
      if (!lastPosition || x !== lastPosition.x || z !== lastPosition.z || yaw !== lastPosition.yaw || walking !== lastPosition.walking) {
        lastPosition = { x, z, yaw, roomId: room?.id, room: room?.name, near: nearest(), walking };
        onPosition(lastPosition);
      }
      lastPublish = time;
    }
    renderer.render(world, camera);
  });

  return {
    renderer, world, rig, camera, pickables: gallery.pickables, moveIntent, nearest,
    reset, walkTo, setTour, setKey,
    stop: () => { steps.length = 0; },
    setXrUpdate: (callback) => { xrUpdate = callback; },
    setXR: (active) => {
      xrActive = active;
      keys.clear();
      steps.length = 0;
      camera.position.set(0, active ? 0 : eyeHeight, 0);
      camera.rotation.set(0, 0, 0);
      pitch = 0;
      applyView();
    },
  };
}

