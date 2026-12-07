'use strict';

const SCALE = 3;
const SNOW_COLORS = ['#ffffff', '#f6fbff', '#e4f0fb', '#b9d3ec', '#8fb2d6'];

function checkConnected(grid, label) {
  const H = grid.length;
  const W = grid[0].length;
  const occupied = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (grid[y][x] !== -1) occupied.push([x, y]);
    }
  }
  if (occupied.length === 0) throw new Error(`${label}: empty grid`);
  const seen = new Set([occupied[0].join(',')]);
  const queue = [occupied[0]];
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      const key = `${nx},${ny}`;
      if (nx >= 0 && nx < W && ny >= 0 && ny < H && grid[ny][nx] !== -1 && !seen.has(key)) {
        seen.add(key);
        queue.push([nx, ny]);
      }
    }
  }
  if (seen.size !== occupied.length) {
    throw new Error(`${label}: disconnected pixels (${seen.size}/${occupied.length})`);
  }
  return occupied.length;
}

function gridToSvg(grid, palette, scale = SCALE) {
  const H = grid.length;
  const W = grid[0].length;
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W * scale}" height="${H * scale}" viewBox="0 0 ${W * scale} ${H * scale}" shape-rendering="crispEdges">`
  ];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W;) {
      const color = grid[y][x];
      let end = x + 1;
      while (end < W && grid[y][end] === color) end++;
      if (color !== -1) {
        lines.push(`  <rect x="${x * scale}" y="${y * scale}" width="${(end - x) * scale}" height="${scale}" fill="${palette[color]}"/>`);
      }
      x = end;
    }
  }
  return lines.concat('</svg>', '').join('\n');
}

module.exports = {
  SCALE,
  SNOW_COLORS,
  checkConnected,
  gridToSvg
};
