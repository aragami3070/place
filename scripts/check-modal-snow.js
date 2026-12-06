#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const T = [3,4,5,6,6,7,7,8,8,9,9,9,9,9,9,8,8,7,7,6,6,5,5,4,4,5,5,6,7,7,8,8,9,9,10,10,11,11,11,11,10,10,9,9,8,8,7,7,6,6,5,5,5,6,6,6,5,5,4,4,3,3,2,2,1,1];
const lumps = [[4,9,3],[16,23,4],[30,34,3],[38,44,3],[50,55,2],[58,61,2]];
const W = T.length, H = 22, SCALE = 3;
const colors = ['#ffffff', '#f6fbff', '#e4f0fb', '#b9d3ec', '#8fb2d6'];

function makeGrid(right) {
  const grid = Array.from({length: H}, () => Array(W).fill(-1));
  // T gives the height above the common y=0 baseline. Shift the baseline
  // down in the SVG so the highest point fits at canvas y=0.
  const baseline = Math.max(...T);
  const top = T.map(t => baseline - t);
  const bottom = T.map(() => baseline);
  function put(x, y, color) {
    if (x >= 0 && x < W && y >= 0 && y < H) grid[y][x] = color;
  }
  for (let x = 0; x < W; x++) {
    for (let y = top[x]; y <= bottom[x]; y++) {
      put(x, y, y === top[x] ? 0 : y === bottom[x] ? 3 : y === bottom[x] - 1 ? 2 : 1);
    }
  }
  for (const [start, end, depth] of lumps) {
    for (let row = 1; row <= depth; row++) {
      for (let x = start + row - 1; x <= end - row + 1; x++) {
        if (x < W) put(x, bottom[x] + row, row === depth ? 4 : 2);
      }
    }
  }
  // Sleeve reaches y=14; its last four rows taper to 6, 6, 4, 2 cells.
  for (let y = 0; y <= 14; y++) {
    const width = y < 11 ? 6 : [6,6,4,2][y - 11];
    for (let x = 0; x < width; x++) {
      if (y >= top[x] && grid[y][x] === -1) put(x, y, y === 14 ? 4 : 2);
    }
  }
  return right ? grid.map(row => row.slice().reverse()) : grid;
}

function checkConnected(grid, label) {
  const occupied = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grid[y][x] !== -1) occupied.push([x,y]);
  const seen = new Set();
  const queue = [occupied[0]];
  seen.add(occupied[0].join(','));
  for (let i = 0; i < queue.length; i++) {
    const [x,y] = queue[i];
    for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
      if (nx >= 0 && nx < W && ny >= 0 && ny < H && grid[ny][nx] !== -1 && !seen.has(key)) {
        seen.add(key); queue.push([nx,ny]);
      }
    }
  }
  if (seen.size !== occupied.length) throw new Error(`${label}: disconnected pixels (${seen.size}/${occupied.length})`);
  return occupied.length;
}

function svg(grid) {
  const lines = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W*SCALE}" height="${H*SCALE}" viewBox="0 0 ${W*SCALE} ${H*SCALE}" shape-rendering="crispEdges">`];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W;) {
      const color = grid[y][x];
      let end = x + 1;
      while (end < W && grid[y][end] === color) end++;
      if (color !== -1) lines.push(`  <rect x="${x*SCALE}" y="${y*SCALE}" width="${(end-x)*SCALE}" height="${SCALE}" fill="${colors[color]}"/>`);
      x = end;
    }
  }
  return lines.concat('</svg>', '').join('\n');
}

function checkShape(left, right) {
  const baseline = Math.max(...T);
  const heights = new Set();
  for (let x = 0; x < W; x++) {
    const top = left.findIndex(row => row[x] !== -1);
    if (top !== baseline - T[x]) throw new Error(`profile mismatch at x=${x}: ${top}`);
    heights.add(top);
    for (let y = 0; y < H; y++) {
      if (left[y][x] !== right[y][W - 1 - x]) throw new Error(`mirror mismatch at ${x},${y}`);
    }
  }
  if (heights.size < 3) throw new Error('profile must have at least three distinct heights');
  // Three separate local high points, including the smaller third mound.
  for (const [start, end] of [[9,14], [36,39], [53,55]]) {
    const height = T[start];
    if (!T.slice(start, end + 1).every(t => t === height) || T[start - 1] >= height || T[end + 1] >= height) {
      throw new Error(`missing profile maximum at x=${start}..${end}`);
    }
  }
  for (let y = 11; y <= 14; y++) {
    const width = [6,6,4,2][y - 11];
    for (let x = 0; x < width; x++) {
      if (left[y][x] === -1) throw new Error(`sleeve mismatch at ${x},${y}`);
    }
  }
  console.log(`Profile: ${heights.size} heights; maxima x=9..14, 36..39, 53..55; sleeve y=11..14; exact mirror OK`);
}

checkShape(makeGrid(false), makeGrid(true));
const generate = process.argv.slice(2).includes('--generate');
if (process.argv.slice(2).some(arg => arg !== '--generate')) throw new Error('Usage: node scripts/check-modal-snow.js [--generate]');
for (const [name, right] of [['ny-modal-snow.svg', false], ['ny-modal-snow-right.svg', true]]) {
  const grid = makeGrid(right);
  const count = checkConnected(grid, name);
  const file = path.join(root, 'public/img', name);
  const expected = svg(grid);
  if (generate) fs.writeFileSync(file, expected);
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== expected) throw new Error(`${name}: differs from deterministic generated SVG; run with --generate`);
  console.log(`${name}: ${W*SCALE}x${H*SCALE}px, ${count} cells, 4-connected, deterministic SVG OK`);
}
