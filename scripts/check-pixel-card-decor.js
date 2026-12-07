#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { SCALE, SNOW_COLORS, checkConnected, gridToSvg } = require('./lib/ny-pixel-svg');

const root = path.resolve(__dirname, '..');

// 1. Top-left snowdrift: 2 hills (peaks 7u and 5u), valley 3u,
// width ~44% of 380px (56u = 168px), right tail tapers over 8 cols to 1u,
// bottom edge has 3 lumps, left sleeve goes 10u down with rounded bottom.
function makeSnowTL() {
  const profile = [
    // Hill 1 (peak 7u): x = 0..17
    3, 4, 4, 5, 5, 6, 6, 7, 7, 7, 7, 6, 6, 5, 5, 4, 4, 3,
    // Valley (3u): x = 18..23
    3, 3, 3, 3, 3, 3,
    // Hill 2 (peak 5u): x = 24..47
    4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
    // Smooth 8-column taper to 1u: x = 48..55
    3, 3, 3, 2, 2, 2, 1, 1
  ];
  if (profile.length !== 56) throw new Error(`snow-tl profile length ${profile.length} !== 56`);

  const W = profile.length;
  const baseline = Math.max(...profile); // 7
  const sleeveBottom = baseline + 10;    // 10u down from baseline = 17
  const H = sleeveBottom + 1;            // 18u = 54px
  const grid = Array.from({ length: H }, () => Array(W).fill(-1));

  function put(x, y, c) {
    if (x >= 0 && x < W && y >= 0 && y < H) grid[y][x] = c;
  }

  // Main snow body above baseline (y = baseline - profile[x] .. baseline)
  for (let x = 0; x < W; x++) {
    const top = baseline - profile[x];
    for (let y = top; y <= baseline; y++) {
      const color = y === top ? 0 : y === baseline ? 3 : y === baseline - 1 ? 2 : 1;
      put(x, y, color);
    }
  }

  // 3 hanging lumps on the bottom edge (depth 2..3u below baseline)
  const lumps = [[8, 15, 3], [23, 29, 2], [37, 43, 2]];
  for (const [start, end, depth] of lumps) {
    for (let row = 1; row <= depth; row++) {
      for (let x = start + row - 1; x <= end - row + 1; x++) {
        if (x < W) put(x, baseline + row, row === depth ? 4 : 2);
      }
    }
  }

  // Left sleeve going down 10u below baseline with rounded bottom
  const sleeveWidths = [5, 5, 5, 5, 5, 5, 4, 4, 3, 2];
  for (let i = 0; i < sleeveWidths.length; i++) {
    const y = baseline + 1 + i;
    const w = sleeveWidths[i];
    for (let x = 0; x < w; x++) {
      const isBottom = i === sleeveWidths.length - 1 || x >= (sleeveWidths[i + 1] || 0);
      const isHighlight = x === 0 && i < sleeveWidths.length - 1;
      put(x, y, isBottom ? 4 : isHighlight ? 1 : 2);
    }
  }

  // Checks
  const distinctHeights = new Set(profile);
  if (distinctHeights.size < 5) throw new Error(`snow-tl needs >=5 distinct heights, got ${distinctHeights.size}`);
  if (Math.max(...profile.slice(0, 18)) !== 7) throw new Error('snow-tl hill 1 peak must be 7u');
  if (Math.min(...profile.slice(17, 24)) !== 3) throw new Error('snow-tl valley must be 3u');
  if (Math.max(...profile.slice(24, 48)) !== 5) throw new Error('snow-tl hill 2 peak must be 5u');
  if (profile[W - 1] !== 1) throw new Error('snow-tl right end must taper to 1u');

  return { grid, palette: SNOW_COLORS };
}

// 2. Top-right red pixel bow: 13u x 11u (39x33px), loops 5u x 6u, knot 3u x 3u, tails 2-3u x 5u with 1u V-notch
const BOW_PALETTE = ['#d62839', '#ff5a68', '#8f1a28', '#b81f33'];

function parseAsciiGrid(rows, map) {
  return rows.map(row =>
    row.split('').map(ch => (ch === '.' ? -1 : map[ch]))
  );
}

function makeBowTR() {
  const rows = [
    '111.......111',
    '1111.....1111',
    '0000031300002',
    '0000033300002',
    '0000223200022',
    '2222.020.2222',
    '....00.00....',
    '...002.200...',
    '..002...200..',
    '..002...200..',
    '..0.2...2.0..'
  ];
  const grid = parseAsciiGrid(rows, { '0': 0, '1': 1, '2': 2, '3': 3 });
  return { grid, palette: BOW_PALETTE };
}

// Mobile bow (<480px): 11u x 8u (33x24px) on exact u=3px grid
function makeBowTRSmall() {
  const rows = [
    '11.......11',
    '111.313.111',
    '00003330002',
    '00022320022',
    '222.020.222',
    '...00.00...',
    '..002.200..',
    '..0.2.2.0..'
  ];
  const grid = parseAsciiGrid(rows, { '0': 0, '1': 1, '2': 2, '3': 3 });
  return { grid, palette: BOW_PALETTE };
}

// Shared helper to paint a flat-bottomed mini-snowdrift dome at the bottom of a grid
function paintSnowDome(grid, heights) {
  const H = grid.length;
  const W = heights.length;
  for (let x = 0; x < W; x++) {
    const h = heights[x];
    const top = H - h;
    for (let y = top; y < H; y++) {
      let c = 1;
      if (y === top) c = 0;
      else if (y === H - 1) c = 3;
      else if (y === H - 2) c = 2;
      grid[y][x] = c;
    }
  }
}

// 3. Bottom-left mini-snowdrift (14 cols, peak 5u) + red ornament (7u diameter, sunk 1u, gold cap + loop)
function makeCornerBL() {
  const palette = [
    ...SNOW_COLORS, // 0..4
    '#d62839',      // 5: red main
    '#ff8a95',      // 6: red highlight
    '#8f1a28',      // 7: red shadow
    '#e9b943',      // 8: gold cap
    '#c98a12',      // 9: gold dark / loop
    '#fff1b8'       // 10: gold bright
  ];
  const heights = [1, 2, 3, 4, 4, 5, 5, 5, 4, 4, 3, 2, 2, 1];
  const W = 14;
  const H = 13;
  const grid = Array.from({ length: H }, () => Array(W).fill(-1));

  // Draw red ornament first (y = 0..8, centered at x = 3..9, sunk 1u into peak y=8)
  const ballRows = [
    { y: 0, x: 6, cells: [9] },                      // loop top
    { y: 1, x: 5, cells: [9, 10, 9] },               // gold cap
    { y: 2, x: 5, cells: [5, 5, 5] },                // ball row 1 (3u)
    { y: 3, x: 4, cells: [5, 6, 6, 5, 5] },          // ball row 2 (5u) + 2x2 highlight
    { y: 4, x: 3, cells: [5, 6, 6, 5, 5, 5, 7] },    // ball row 3 (7u)
    { y: 5, x: 3, cells: [5, 5, 5, 5, 5, 5, 7] },    // ball row 4 (7u)
    { y: 6, x: 3, cells: [5, 5, 5, 5, 5, 7, 7] },    // ball row 5 (7u)
    { y: 7, x: 4, cells: [5, 5, 5, 7, 7] },          // ball row 6 (5u)
    { y: 8, x: 5, cells: [7, 7, 7] }                 // ball row 7 (3u, sunk 1u into snow)
  ];
  for (const { y, x, cells } of ballRows) {
    for (let i = 0; i < cells.length; i++) {
      grid[y][x + i] = cells[i];
    }
  }

  // Paint snow dome over the bottom so the ornament sits nestled 1u inside the snow
  paintSnowDome(grid, heights);

  return { grid, palette };
}

// 4. Bottom-right mini-snowdrift (14 cols, peak 6u: 1,2,3,4,5,5,6,6,5,5,4,3,2,1) + gold bell (6u base x 6u height, sunk 1u)
function makeCornerBR() {
  const palette = [
    ...SNOW_COLORS, // 0..4
    '#ffcc4d',      // 5: gold main
    '#fff1b8',      // 6: gold highlight
    '#c98a12'       // 7: gold shadow
  ];
  const heights = [1, 2, 3, 4, 5, 5, 6, 6, 5, 5, 4, 3, 2, 1];
  const W = 14;
  const H = 13;
  const grid = Array.from({ length: H }, () => Array(W).fill(-1));

  // Draw gold bell (y = 0..7, centered at x = 4..9, clapper at y = 7 sunk 1u into snow peak y = 7)
  const bellRows = [
    { y: 0, x: 6, cells: [7, 7] },                   // top loop
    { y: 1, x: 6, cells: [6, 7] },                   // bell row 1 (2u)
    { y: 2, x: 5, cells: [6, 5, 5, 7] },             // bell row 2 (4u)
    { y: 3, x: 5, cells: [6, 5, 5, 7] },             // bell row 3 (4u)
    { y: 4, x: 5, cells: [6, 5, 5, 7] },             // bell row 4 (4u)
    { y: 5, x: 4, cells: [6, 5, 5, 5, 7, 7] },       // bell row 5 (6u)
    { y: 6, x: 4, cells: [5, 5, 5, 5, 7, 7] },       // bell row 6 (6u base)
    { y: 7, x: 6, cells: [7, 7] }                    // clapper (2u under base, sunk 1u into snow)
  ];
  for (const { y, x, cells } of bellRows) {
    for (let i = 0; i < cells.length; i++) {
      grid[y][x + i] = cells[i];
    }
  }

  // Paint snow dome at bottom (y = 7..12), keeping clapper visible at y=7, x=6..7!
  paintSnowDome(grid, heights);
  // Restore clapper peeking at y=7 so it sits right at the snow rim
  grid[7][6] = 7;
  grid[7][7] = 7;

  return { grid, palette };
}

const assets = [
  ['ny-card-snow-tl.svg', makeSnowTL],
  ['ny-card-bow-tr.svg', makeBowTR],
  ['ny-card-bow-tr-sm.svg', makeBowTRSmall],
  ['ny-card-corner-bl.svg', makeCornerBL],
  ['ny-card-corner-br.svg', makeCornerBR]
];

const generate = process.argv.slice(2).includes('--generate');
if (process.argv.slice(2).some(arg => arg !== '--generate')) {
  throw new Error('Usage: node scripts/check-pixel-card-decor.js [--generate]');
}

for (const [name, build] of assets) {
  const { grid, palette } = build();
  const count = checkConnected(grid, name);
  const expected = gridToSvg(grid, palette, SCALE);
  const file = path.join(root, 'public/img', name);
  if (generate) fs.writeFileSync(file, expected);
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== expected) {
    throw new Error(`${name}: differs from deterministic generated SVG; run with --generate`);
  }
  console.log(`${name}: ${grid[0].length * SCALE}x${grid.length * SCALE}px (${grid[0].length}x${grid.length}u), ${count} cells, 4-connected, OK`);
}
