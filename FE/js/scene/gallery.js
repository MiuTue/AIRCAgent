import * as THREE from 'three';

function material(color, settings = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.72, ...settings });
}

function box(parent, width, height, depth, x, y, z, surface) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), surface);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function glow(color, intensity = 1.3) {
  return material(color, { emissive: color, emissiveIntensity: intensity });
}

export function labelTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function slabSign(parent, position, width, height, heading, subheading, tint) {
  const map = labelTexture(896, 256, (ctx) => {
    ctx.fillStyle = '#122031';
    ctx.fillRect(0, 0, 896, 256);
    ctx.fillStyle = tint;
    ctx.fillRect(392, 30, 112, 8);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#eef7fa';
    ctx.font = '700 57px "Segoe UI", sans-serif';
    ctx.fillText(heading, 448, 125, 810);
    ctx.fillStyle = tint;
    ctx.font = '600 28px "Segoe UI", sans-serif';
    ctx.fillText(subheading, 448, 185, 810);
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map }));
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function oriented(parent, x, y, z, [frontX, frontZ]) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.y = Math.atan2(frontX, frontZ);
  parent.add(group);
  return group;
}

// Bake static highlights and contact shadows once, without real-time shadow maps in XR.
function flooring(room, layout, exhibits) {
  const [left, back] = room.min_xz;
  const w = room.max_xz[0] - left, d = room.max_xz[1] - back;
  const map = labelTexture(1024, 1024, (ctx, size) => {
    ctx.scale(size / w, size / d);
    ctx.fillStyle = room.id === 'lobby' ? '#bdb7ab' : room.floor_color;
    ctx.fillRect(0, 0, w, d);
    let seed = 137;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) {
      ctx.fillStyle = `rgba(28,34,41,${rand() * .09})`;
      ctx.fillRect(x, z, 1, 1);
      ctx.strokeStyle = '#24252c55';
      ctx.lineWidth = .009;
      ctx.strokeRect(x, z, 1, 1);
    }
    for (let i = 0; i < 42000; i++) {
      ctx.fillStyle = i % 2 ? '#ffffff38' : '#302c242e';
      ctx.fillRect(rand()*w, rand()*d, rand()*.029, .013);
    }
    for (const offset of [.27, .73]) {
      const wash = ctx.createLinearGradient(w*offset-.85, 0, w*offset+.85, 0);
      wash.addColorStop(0, '#ffffff00');
      wash.addColorStop(.5, '#fffbe742');
      wash.addColorStop(1, '#ffffff00');
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, w, d);
    }
    for (let i = 0; i < 32; i++) {
      ctx.strokeStyle = `rgba(21,19,27,${.067*(1-i/32)**3})`;
      ctx.lineWidth = .024;
      ctx.strokeRect(i*.012, i*.012, w-i*.024, d-i*.024);
    }
    const objects = [...layout.fixtures, ...exhibits.map(e => ({...e.display, room_id:e.room_id}))];
    for (const obj of objects.filter(o => o.room_id === room.id)) {
      const [x,,z] = obj.position;
      const [a,,b] = obj.size_m;
      const [width, depth] = obj.front_xz?.[0] ? [b,a] : [a,b];
      for (let i = 0; i < 32; i++) {
        const r = i*.015;
        ctx.fillStyle = `rgba(19,16,26,${.105*(1-i/32)**2})`;
        ctx.beginPath();
        ctx.roundRect(x-left-width/2-r,z-back-depth/2-r,width+2*r,depth+2*r,r);
        ctx.fill();
      }
    }
  });
  return material('#f5f2ed', { map, roughness: .48 });
}

function wallFinish() {
  const map = labelTexture(512, 512, (ctx) => {
    const shade = ctx.createLinearGradient(0,0,0,512);
    for (const [stop,color] of [[0,'#524d48'],[.08,'#f3e6d1'],[.24,'#c2bfb6'],[.86,'#96999a'],[1,'#474851']])
      shade.addColorStop(stop,color);
    ctx.fillStyle = shade;
    ctx.fillRect(0,0,512,512);
    for (let i=0;i<512;i+=128) {
      ctx.fillStyle='#24293545';
      ctx.fillRect(i,0,1.5,512);
      ctx.fillStyle='#ffffff55';
      ctx.fillRect(i+2,0,1,512);
    }
  });
  return material('#ffffff',{map});
}

function oak() {
  const map = labelTexture(1024,512,(ctx) => {
    for (let i=0;i<32;i++) {
      const x = i*32;
      const grain = ctx.createLinearGradient(x,0,x+32,0);
      for (const [stop,color] of [[0,'#34241c'],[.14,'#563622'],[.18,'#e2b688'],[.25,'#ba8050'],[.85,'#a06740'],[1,'#352319']])
        grain.addColorStop(stop,color);
      ctx.fillStyle = grain;
      ctx.fillRect(x,0,32,512);
    }
    for (let i=0;i<3200;i++) {
      ctx.fillStyle = i%2 ? '#341e111c' : '#ffdbb723';
      ctx.fillRect((i*397)%1024,(i*233)%512,.9,40+i%96);
    }
  });
  return material('#ffffff',{map});
}

function deskPlant(world,x,y,z) {
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(.112,.078,.18,24),material('#ece2cd'));
  pot.position.set(x,y+.09,z);
  world.add(pot);
  const leaves = new THREE.InstancedMesh(new THREE.SphereGeometry(1,10,6),material('#ffffff'),24);
  const leaf = new THREE.Object3D();
  for (let i=0;i<24;i++) {
    const angle = i*2.4, spread = .05+.1*i/24;
    leaf.position.set(x+spread*Math.sin(angle), y+.38-i*.007,z+spread*Math.cos(angle));
    leaf.rotation.set(.18+i*.052,angle,0,'YXZ');
    leaf.scale.set(.046,.18,.015);
    leaf.updateMatrix();
    leaves.setMatrixAt(i,leaf.matrix);
    leaves.setColorAt(i,new THREE.Color(['#346442','#69934c','#487c49'][i%3]));
  }
  world.add(leaves);
}

function addReception(world, model, surfaces) {
  const [x, y, z] = model.position;
  const [w, h, d] = model.size_m;
  box(world, w, h, d, x, y, z, surfaces.navy);
  box(world, w, h-.16, d+.012, x, y+.04, z, surfaces.oak);
  deskPlant(world,x-w*.38,y+h/2+.036,z);
  const top = y+h/2;
  box(world,.34,.025,.21,x+.76,top+.05,z,surfaces.navy);
  box(world,.067,.24,.06,x+.76,top+.17,z,surfaces.metal);
  box(world,.58,.34,.045,x+.76,top+.34,z,surfaces.navy);
  slabSign(world,[x+.76,top+.34,z+.024],.55,.31,'WELCOME','AIRC','#89f1da');
  box(world, w + 0.08, 0.07, d + 0.06, x, y + h / 2, z, surfaces.metal);
  box(world, w - 0.25, 0.025, 0.026, x, 0.118, z + d / 2 + .009, surfaces.mint);
  slabSign(world, [x, y + 0.06, z + d / 2 + 0.014], 1.14, 0.46, 'AIRC', 'ĐÓN TIẾP', '#89f1da');

  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.38, 1),
    material('#70f7d5', { emissive: '#36a897', emissiveIntensity: 0.55, metalness: 0.63, roughness: 0.25 }),
  );
  const wire = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(0.51, 1)),
    new THREE.LineBasicMaterial({ color: '#b4fff0', transparent: true, opacity: 0.85 }),
  );
  const sculpture = new THREE.Group();
  sculpture.add(core, wire);
  sculpture.scale.setScalar(.58);
  sculpture.position.set(x, 1.82, z);
  world.add(sculpture);
  return sculpture;
}

function furnitureScreen(parent, width, height, x, y, z, draw) {
  const map = labelTexture(480, 288, draw);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map }));
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function screenBackground(ctx, w, h, tint) {
  ctx.fillStyle = '#142238';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = tint;
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, w - 6, h - 6);
}

function drawTravelMap(ctx, w, h) {
  screenBackground(ctx, w, h, '#59dbba');
  ctx.fillStyle = '#204d50';
  ctx.fillRect(20, 28, 144, 212);
  ctx.fillRect(326, 51, 125, 190);
  ctx.strokeStyle = '#e5f5ee';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(75, 184);
  ctx.lineTo(201, 91);
  ctx.lineTo(360, 163);
  ctx.stroke();
  for (const [x, y, text] of [[75, 184, 'BẢO TÀNG'], [201, 91, 'QUÁN ĂN'], [360, 163, 'CÔNG VIÊN']]) {
    ctx.fillStyle = '#6cf3ce';
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e5f5ee';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(text, x - 29, y + 38);
  }
}

function drawVqaSample(ctx, w, h) {
  screenBackground(ctx, w, h, '#8bc8ff');
  ctx.font = 'bold 21px sans-serif';
  ctx.fillStyle = '#e1f0ff';
  ctx.fillText('ẢNH MẪU', 26, 47);
  for (const [x, color] of [[40, '#5596dc'], [145, '#5596dc'], [250, '#5596dc'], [355, '#ebc36f']]) {
    ctx.fillStyle = color;
    ctx.fillRect(x, 99, 63, 66);
  }
  ctx.fillStyle = '#e1f0ff';
  ctx.fillText('Có bao nhiêu khối xanh?', 26, 228);
}

function drawCameraSample(ctx, w, h) {
  screenBackground(ctx, w, h, '#dfab72');
  for (const [x, color] of [[27, '#79dcc2'], [254, '#e9bb7f']]) {
    ctx.fillStyle = '#324558';
    ctx.fillRect(x, 55, 199, 178);
    ctx.strokeStyle = color;
    ctx.strokeRect(x + 71, 82, 51, 102);
    ctx.fillStyle = color;
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('ĐỐI TƯỢNG 01', x + 18, 214);
  }
}

function addRoomFixture(world, model, surfaces, front) {
  const { kind, color, position: [x, y, z], size_m: [w, h, d] } = model;
  const finish = material(color);
  const turns = front[0] !== 0;
  const width = turns ? d : w;
  const depth = turns ? w : d;
  const fixture = oriented(world, x, y, z, front);
  if (kind === 'tripod') {
    for (const [dx, dz] of [[-0.3, 0.24], [0.3, 0.24], [0, -0.31]]) {
      const foot = new THREE.Vector3(dx, -h / 2, dz);
      const top = new THREE.Vector3(0, h / 2 - 0.2, 0);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, top.distanceTo(foot), 8), surfaces.metal);
      leg.position.copy(foot).lerp(top, 0.5);
      leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.sub(foot).normalize());
      fixture.add(leg);
    }
    box(fixture, 0.35, 0.24, 0.31, 0, h / 2 - 0.09, 0, finish);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.093, 0.103, 0.12, 24), surfaces.navy);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, h / 2 - 0.09, 0.20);
    fixture.add(lens);
    return;
  }
  for (const offset of [-1, 1]) {
    box(fixture, 0.084, h - 0.08, depth * 0.72, offset * (width / 2 - 0.13), -0.06, 0, surfaces.navy);
  }
  box(fixture, width, 0.13, depth, 0, h / 2 - 0.055, 0, finish);
  if (kind === 'map_table') {
    const graphic = furnitureScreen(fixture, width * 0.88, depth * 0.82, 0, h / 2 + 0.012, 0, drawTravelMap);
    graphic.rotation.x = -Math.PI / 2;
  } else if (kind === 'sample_board' || kind === 'monitor') {
    const screenWidth = Math.min(1.22, width);
    box(fixture, screenWidth + 0.05, 0.75, 0.07, 0, h / 2 + 0.43, 0, surfaces.navy);
    furnitureScreen(fixture, screenWidth, 0.71, 0, h / 2 + 0.43, 0.038, kind === 'sample_board' ? drawVqaSample : drawCameraSample);
  } else if (kind === 'headset_stand') {
    box(fixture, 0.09, 0.28, 0.10, 0, h / 2 + 0.13, 0, surfaces.metal);
    box(fixture, 0.41, 0.23, 0.25, 0, h / 2 + 0.32, 0.03, surfaces.navy);
    box(fixture, 0.36, 0.09, 0.016, 0, h / 2 + 0.33, 0.165, glow('#c8aeff', 0.55));
  } else if (kind === 'console' || kind === 'workstation') {
    box(fixture, Math.min(0.62, width * 0.68), 0.32, 0.075, 0, h / 2 + 0.22, -depth * 0.24, surfaces.navy);
    box(fixture, Math.min(0.58, width * 0.61), 0.22, 0.012, 0, h / 2 + 0.23, -depth * 0.24 + 0.04, glow(color, 0.42));
  }
}

export function buildGallery(world, catalog) {
  const layout = catalog.scene;
  const solids = [];
  const pickables = [];
  const markers = new Map();
  const zones = new Map(layout.rooms.map((room) => [room.id, room]));
  const surfaces = {
    wall: wallFinish(), oak: oak(), trim: material('#27374b'), navy: material('#152b42'),
    metal: material('#b3c5d1', { metalness: 0.42, roughness: 0.32 }),
    ceiling: material('#908983'), mint: glow('#66fae0'), warm: glow('#ffebcc', 1.9),
  };
  world.background = new THREE.Color('#263b51');
  world.fog = new THREE.Fog('#263b51', 12, 34);
  world.add(new THREE.HemisphereLight('#fff9ef', '#d1d5da', 1.87));
  const keyLight = new THREE.DirectionalLight('#fff5e1', 1.55);
  keyLight.position.set(-4, 8, 7);
  world.add(keyLight);

  for (const room of layout.rooms) {
    const [minX, minZ] = room.min_xz;
    const [maxX, maxZ] = room.max_xz;
    const x = (minX + maxX) / 2;
    const z = (minZ + maxZ) / 2;
    const w = maxX - minX;
    const d = maxZ - minZ;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), flooring(room, layout, catalog.exhibits));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(x, layout.floor_y, z);
    floor.receiveShadow = true;
    world.add(floor);
    box(world, w, 0.08, d, x, layout.wall_height_m + 0.04, z, surfaces.ceiling);
    for (const offset of [-w * 0.23, w * 0.23]) {
      box(world, 0.055, 0.033, d - 0.48, x + offset, layout.wall_height_m - 0.055, z, surfaces.warm);
    }
  }

  for (const wall of layout.walls) {
    const [x1, z1] = wall.from_xz;
    const [x2, z2] = wall.to_xz;
    const x = (x1 + x2) / 2;
    const z = (z1 + z2) / 2;
    const horizontal = z1 === z2;
    const w = horizontal ? Math.abs(x2 - x1) : layout.wall_thickness_m;
    const d = horizontal ? layout.wall_thickness_m : Math.abs(z2 - z1);
    box(world, w, layout.wall_height_m, d, x, layout.wall_height_m / 2, z, surfaces.wall);
    box(world, w + 0.02, 0.13, d + 0.02, x, 0.065, z, surfaces.trim);
    box(world, w + 0.025, 0.045, d + 0.025, x, layout.wall_height_m - 0.25, z, surfaces.warm);
    solids.push({ x, z, halfX: w / 2, halfZ: d / 2 });
  }

  const fronts = new Map([['lobby', [0, 1]]]);
  for (const portal of layout.portals) {
    const [x, z] = portal.center_xz;
    const zone = zones.get(portal.room_ids.find((name) => name !== 'lobby'));
    const exhibit = catalog.exhibits.find((item) => item.room_id === zone.id);
    const tint = zone.accent_color;
    const light = glow(tint);
    const portalFrame = oriented(world, x, 0, z, portal.front_xz);
    fronts.set(zone.id, portal.front_xz);
    // Warm timber panels and framed prints face the lobby, clear of the doorway.
    for (const side of [-1, 1]) {
      const offset = side * (portal.width_m / 2 + 1.36);
      box(portalFrame,1.94,3,.045,offset,1.62,layout.wall_thickness_m/2+.025,surfaces.oak);
      const face = layout.wall_thickness_m/2+.09;
      box(portalFrame,1.18,1.52,.08,offset,1.68,face,surfaces.navy);
      const print = labelTexture(512,672,(ctx) => {
        ctx.fillStyle = '#f7f2e8';
        ctx.fillRect(0,0,512,672);
        ctx.fillStyle = '#142e41';
        ctx.fillRect(24,24,464,624);
        ctx.fillStyle = tint;
        ctx.beginPath();
        ctx.arc(side<0?194:318,213,109,0,Math.PI*2);
        ctx.fill();
        for (let i=0;i<40;i++) {
          ctx.beginPath();
          ctx.moveTo(25,332+i*5);
          ctx.bezierCurveTo(169,158+i*9,318,577-i*4,487,270+i*6);
          ctx.strokeStyle = i%4 ? tint : '#ffffff';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.font='600 35px Segoe UI, sans-serif';
        ctx.fillStyle='#ffffff';
        ctx.fillText(side<0?'AIRC':exhibit.name,54,602,410);
      });
      const art = new THREE.Mesh(new THREE.PlaneGeometry(1.12,1.46),new THREE.MeshBasicMaterial({map:print,toneMapped:false}));
      art.position.set(offset,1.68,face+.041);
      portalFrame.add(art);
    }
    for (const side of [-1, 1]) {
      const post = side * (portal.width_m / 2 + 0.055);
      box(portalFrame, 0.12, 2.52, 0.26, post, 1.26, 0, surfaces.navy);
      box(portalFrame, 0.027, 2.42, 0.017, post, 1.21, 0.139, light);
    }
    box(portalFrame, portal.width_m + 0.23, 0.61, 0.26, 0, 2.81, 0, surfaces.navy);
    slabSign(portalFrame, [0, 2.81, 0.136], portal.width_m + 0.10, 0.55, zone.name, exhibit.id, tint);
    slabSign(portalFrame, [0, 2.81, -0.136], portal.width_m + 0.10, 0.55, 'Sảnh đón tiếp', 'AIRC', '#a1eddf').rotation.y = Math.PI;
    box(portalFrame, portal.width_m, 0.013, 0.20, 0, 0.008, 0, light);
    for (const side of [-1, 1]) box(portalFrame, 0.025, 0.012, 2, side * 0.95, 0.007, 1.12, light);
  }

  let sculpture;
  for (const fixture of layout.fixtures) {
    const [x, , z] = fixture.position;
    const [w, , d] = fixture.size_m;
    solids.push({ x, z, halfX: w / 2, halfZ: d / 2 });
    if (fixture.kind === 'reception') sculpture = addReception(world, fixture, surfaces);
    else addRoomFixture(world, fixture, surfaces, fronts.get(fixture.room_id));
  }
  const ceilingRing = new THREE.Mesh(new THREE.RingGeometry(1.99, 2.06, 56), new THREE.MeshBasicMaterial({ color: '#9cf4e5', side: THREE.DoubleSide }));
  ceilingRing.rotation.x = -Math.PI / 2;
  ceilingRing.position.set(0, layout.wall_height_m - 0.028, -0.65);
  world.add(ceilingRing);

  for (const exhibit of catalog.exhibits) {
    const { display } = exhibit;
    const [x, y, z] = display.position;
    const [w, h, d] = display.size_m;
    const accent = zones.get(exhibit.room_id).accent_color;
    const facing = oriented(world, x, y, z, display.front_xz);
    const shell = material('#15283b', { metalness: 0.32, roughness: 0.36 });
    const base = display.shape === 'cylinder'
      ? new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, h, 28), shell)
      : new THREE.Mesh(new THREE.BoxGeometry(w, h, d), shell);
    facing.add(base);
    box(facing, 2.05, 0.68, 0.055, 0, h / 2 + 0.39, 0, surfaces.navy);
    const screen = slabSign(facing, [0, h / 2 + 0.39, 0.029], 2.02, 0.63, exhibit.name, exhibit.id, accent);
    const shelf = box(facing, w + 0.02, 0.035, d + 0.025, 0, h / 2, 0, glow(accent, 0.55));
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.40, 48),
      new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.4, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    const [approachX, , approachZ] = display.approach_floor_position;
    ring.position.set(approachX, 0.018, approachZ);
    world.add(ring);
    for (const object of [base, screen, shelf, ring]) {
      object.userData.exhibitId = exhibit.id;
      pickables.push(object);
    }
    const swapped = display.front_xz[0] !== 0;
    solids.push({ x, z, halfX: (swapped ? d : w) / 2, halfZ: (swapped ? w : d) / 2 });
    markers.set(exhibit.id, { ring, shelf, screen, accent });
  }

  return { layout, solids, pickables, markers, sculpture };
}
