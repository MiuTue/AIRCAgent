import * as THREE from 'three';
import { labelTexture } from '../scene/gallery.js';

function wrap(ctx, text, x, y, limit, step, rows) {
  let line = '';
  let row = 1;
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > limit && line) {
      if (row >= rows) { ctx.fillText(`${line}…`, x, y); return; }
      ctx.fillText(line, x, y);
      y += step;
      row += 1;
      line = word;
    } else line = next;
  }
  if (line) ctx.fillText(line, x, y);
}

export async function enableHeadset(gallery, button, hint, controller) {
  const { renderer, world, rig } = gallery;
  if (!window.isSecureContext || !navigator.xr || !await navigator.xr.isSessionSupported('immersive-vr').catch(() => false)) {
    button.title = 'Cần trình duyệt WebXR và kính VR hoặc bộ giả lập.';
    hint.textContent = 'Desktop · WebXR cần thiết bị hỗ trợ';
    return;
  }

  renderer.xr.setReferenceSpaceType('local-floor');
  const panelHeight = 720;
  const hud = new THREE.Mesh(
    new THREE.PlaneGeometry(1.22, 1.22 * panelHeight / 950),
    new THREE.MeshBasicMaterial({ depthTest: false }),
  );
  hud.renderOrder = 10;
  hud.visible = false;
  world.add(hud);
  const raycaster = new THREE.Raycaster();
  const head = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const side = new THREE.Vector3();
  const facing = new THREE.Vector3();
  const target = new THREE.Vector3();
  const rotation = new THREE.Matrix4();
  const inputSources = new Map();
  let previous = '';
  let placed = false;
  let activeSession = null;
  let actions = [];

  function updatePanel(panel) {
    const key = JSON.stringify(panel);
    if (key === previous) return;
    previous = key;
    const nextMap = labelTexture(950, panelHeight, (ctx) => {
      ctx.fillStyle = '#101926';
      ctx.fillRect(0, 0, 950, panelHeight);
      ctx.strokeStyle = '#58b6a8';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, 944, panelHeight - 6);
      ctx.fillStyle = '#80efd7';
      ctx.font = '700 26px "Segoe UI", sans-serif';
      ctx.fillText('AIRC   /   HƯỚNG DẪN VIÊN', 39, 56);
      if (panel.progress) {
        ctx.textAlign = 'right';
        ctx.fillText(panel.progress, 911, 56, 465);
        ctx.textAlign = 'left';
      }
      ctx.fillStyle = '#f2f8fb';
      ctx.font = '700 38px "Segoe UI", sans-serif';
      ctx.fillText(panel.title, 39, 111, 872);
      ctx.font = '26px "Segoe UI", sans-serif';
      ctx.fillStyle = '#c5d6e5';
      wrap(ctx, panel.body, 39, 155, 873, 35, 5);
      if (panel.source) {
        ctx.fillStyle = '#80efd7';
        ctx.font = '20px "Segoe UI", sans-serif';
        ctx.fillText(panel.source, 39, 327, 870);
      }
      actions = panel.actions.map((action, index) => {
        const y = 349 + index * 66;
        ctx.fillStyle = index === 0 ? '#74ead1' : '#23384d';
        ctx.fillRect(38, y, 874, 54);
        ctx.fillStyle = index === 0 ? '#092920' : '#e8f4fa';
        ctx.font = '700 24px "Segoe UI", sans-serif';
        ctx.fillText(`${index + 1}. ${action.label}`, 55, y + 35, 845);
        return { ...action, y };
      });
    });
    hud.material.map?.dispose();
    hud.material.map = nextMap;
    hud.material.needsUpdate = true;
  }

  function pointAtPanel(hand) {
    hand.getWorldPosition(raycaster.ray.origin);
    rotation.extractRotation(hand.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(rotation).normalize();
    const hit = raycaster.intersectObject(hud, false)[0];
    if (!hit) return null;
    const x = hit.uv.x * 950;
    const row = (1 - hit.uv.y) * panelHeight;
    const action = actions.find(({ y }) => x >= 38 && x <= 912 && row >= y && row <= y + 54);
    return { hit, action };
  }

  window.addEventListener('keydown', (event) => {
    if (!activeSession || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target.closest?.('input, select, textarea, [contenteditable]')) return;
    const action = actions[Number(event.key) - 1];
    if (action) {
      event.preventDefault();
      controller.action(action.id);
    }
  });

  const pointers = new Map();
  for (let index = 0; index < 2; index += 1) {
    const hand = renderer.xr.getController(index);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -3)]),
      new THREE.LineBasicMaterial({ color: '#92ffe2' }),
    );
    const cursor = new THREE.Mesh(
      new THREE.CircleGeometry(0.013, 24),
      new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false }),
    );
    cursor.renderOrder = hud.renderOrder + 1;
    cursor.visible = false;
    hud.add(cursor);
    pointers.set(hand, cursor);
    line.visible = false;
    hand.add(line);
    rig.add(hand);
    hand.addEventListener('connected', ({ data }) => {
      inputSources.set(hand, data);
      line.visible = true;
    });
    hand.addEventListener('disconnected', () => {
      inputSources.delete(hand);
      line.visible = false;
    });
    hand.addEventListener('select', () => {
      if (!activeSession || !hand.visible) return;
      const panel = pointAtPanel(hand);
      if (panel) {
        if (panel.action) controller.action(panel.action.id);
        return;
      }
      const hit = raycaster.intersectObjects(gallery.pickables)[0];
      if (hit) controller.select(hit.object.userData.exhibitId, gallery.nearest());
    });
  }

  gallery.setXrUpdate((dt) => {
    for (const source of inputSources.values()) {
      const axes = source.gamepad?.axes;
      if (!axes || axes.length < 2) continue;
      const x = axes[axes.length - 2] || 0;
      const y = axes[axes.length - 1] || 0;
      if (Math.hypot(x, y) > 0.23) {
        gallery.moveIntent(x, -y, dt);
        break;
      }
    }
    const view = gallery.camera;
    view.getWorldPosition(head);
    view.getWorldDirection(direction);
    direction.y = 0;
    if (direction.lengthSq() < 0.001) direction.set(0, 0, -1);
    direction.normalize();
    side.set(-direction.z, 0, direction.x);
    target.copy(head).addScaledVector(direction, 1.75).addScaledVector(side, 0.61);
    target.y -= 0.42;
    if (placed) hud.position.lerp(target, Math.min(dt * 5, 1));
    else { hud.position.copy(target); placed = true; }
    hud.lookAt(facing.copy(head).setY(hud.position.y));
    updatePanel(controller.panel());
    hud.updateMatrixWorld();
    for (const [hand, cursor] of pointers) {
      const panel = hand.visible && inputSources.has(hand) && pointAtPanel(hand);
      cursor.visible = Boolean(panel);
      if (panel) {
        cursor.position.copy(panel.hit.point);
        hud.worldToLocal(cursor.position);
        cursor.material.color.set(panel.action ? '#ffad19' : '#ffffff');
      }
    }
  });

  button.disabled = false;
  button.title = 'Vào chế độ WebXR';
  hint.textContent = 'Desktop / VR';
  button.addEventListener('click', async () => {
    if (activeSession) {
      await activeSession.end();
      return;
    }
    try {
      const session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] });
      activeSession = session;
      session.addEventListener('end', () => {
        activeSession = null;
        hud.visible = false;
        inputSources.clear();
        gallery.setXR(false);
        button.querySelector('span').textContent = 'Vào VR';
      }, { once: true });
      gallery.setXR(true);
      placed = false;
      hud.visible = true;
      await renderer.xr.setSession(session);
      if (activeSession !== session) return;
      controller.action('start');
      button.querySelector('span').textContent = 'Thoát VR';
    } catch (error) {
      if (activeSession) await activeSession.end().catch(() => {});
      activeSession = null;
      gallery.setXR(false);
      hint.textContent = 'Không mở được phiên VR';
      controller.error(error.message);
    }
  });
}
