export function drawMap(canvas, catalog, position, tour) {
  const ctx = canvas.getContext('2d');
  const minX = Math.min(...catalog.scene.rooms.map((room) => room.min_xz[0]));
  const minZ = Math.min(...catalog.scene.rooms.map((room) => room.min_xz[1]));
  const maxX = Math.max(...catalog.scene.rooms.map((room) => room.max_xz[0]));
  const maxZ = Math.max(...catalog.scene.rooms.map((room) => room.max_xz[1]));
  const scale = Math.min((canvas.width - 18) / (maxX - minX), (canvas.height - 18) / (maxZ - minZ));
  const point = (x, z) => [
    canvas.width / 2 + (x - (minX + maxX) / 2) * scale,
    canvas.height / 2 + (z - (minZ + maxZ) / 2) * scale,
  ];
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const room of catalog.scene.rooms) {
    const [x, y] = point(...room.min_xz);
    const [maxX, maxY] = point(...room.max_xz);
    ctx.fillStyle = room.id === 'lobby' ? '#2a3c51' : `${room.accent_color}37`;
    ctx.fillRect(x, y, maxX - x, maxY - y);
  }
  ctx.strokeStyle = '#7289a0';
  ctx.lineWidth = 2.5;
  for (const wall of catalog.scene.walls) {
    ctx.beginPath();
    ctx.moveTo(...point(...wall.from_xz));
    ctx.lineTo(...point(...wall.to_xz));
    ctx.stroke();
  }
  for (const exhibit of catalog.exhibits) {
    const [x, , z] = exhibit.display.approach_floor_position;
    const [sx, sy] = point(x, z);
    ctx.fillStyle = tour?.closed?.includes(exhibit.id) ? '#f09a91'
      : tour?.next_exhibit_id === exhibit.id ? '#6ce9cb' : '#deebf5';
    ctx.font = 'bold 19px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(exhibit.id, sx, sy + 1);
  }
  const [x, y] = point(position.x, position.z);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-position.yaw);
  ctx.fillStyle = '#75ffe1';
  ctx.shadowBlur = 10;
  ctx.shadowColor = '#75ffe1';
  ctx.beginPath();
  ctx.moveTo(0, -12);
  ctx.lineTo(8, 8);
  ctx.lineTo(0, 4);
  ctx.lineTo(-8, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
