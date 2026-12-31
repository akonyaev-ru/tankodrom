import {
  CELL_SIZE,
  WALL_HALF,
  PORTAL_RADIUS,
  type Maze,
  type WallEdge,
  type Portal,
  type BoostPad,
  type MatchSettings,
} from './types';
import { SeededRNG } from './prng';

function makeEdge(kind: WallEdge['kind'], seed: number): WallEdge {
  if (kind === 'crackable') {
    return { kind, hp: 2, maxHp: 2, seed };
  }
  return { kind, hp: kind === 'solid' ? 999 : 0, maxHp: kind === 'solid' ? 999 : 0, seed };
}

export function cellCenter(col: number, row: number, cellSize = CELL_SIZE): { x: number; y: number } {
  return {
    x: (col + 0.5) * cellSize,
    y: (row + 0.5) * cellSize,
  };
}

export function isWallPassable(edge: WallEdge, allowCrackable: boolean): boolean {
  if (edge.kind === 'empty' || edge.kind === 'broken') return true;
  if (allowCrackable && edge.kind === 'crackable') return true;
  return false;
}

export function getOpenNeighbors(
  maze: Maze,
  col: number,
  row: number,
  allowCrackable = false,
): Array<{ col: number; row: number; dirX: number; dirY: number; crackable: boolean }> {
  const res: Array<{ col: number; row: number; dirX: number; dirY: number; crackable: boolean }> = [];
  // Up
  if (row > 0) {
    const e = maze.hWalls[row]![col]!;
    if (isWallPassable(e, allowCrackable)) {
      res.push({ col, row: row - 1, dirX: 0, dirY: -1, crackable: e.kind === 'crackable' });
    }
  }
  // Down
  if (row < maze.rows - 1) {
    const e = maze.hWalls[row + 1]![col]!;
    if (isWallPassable(e, allowCrackable)) {
      res.push({ col, row: row + 1, dirX: 0, dirY: 1, crackable: e.kind === 'crackable' });
    }
  }
  // Left
  if (col > 0) {
    const e = maze.vWalls[row]![col]!;
    if (isWallPassable(e, allowCrackable)) {
      res.push({ col: col - 1, row, dirX: -1, dirY: 0, crackable: e.kind === 'crackable' });
    }
  }
  // Right
  if (col < maze.cols - 1) {
    const e = maze.vWalls[row]![col + 1]!;
    if (isWallPassable(e, allowCrackable)) {
      res.push({ col: col + 1, row, dirX: 1, dirY: 0, crackable: e.kind === 'crackable' });
    }
  }
  return res;
}

/** Computes BFS cell distances from a starting cell. */
export function bfsDistances(maze: Maze, startCol: number, startRow: number, allowCrackable = false): Int32Array {
  const total = maze.cols * maze.rows;
  const dist = new Int32Array(total).fill(-1);
  const queue: number[] = [];
  const startIdx = startRow * maze.cols + startCol;
  dist[startIdx] = 0;
  queue.push(startIdx);

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++]!;
    const r = Math.floor(idx / maze.cols);
    const c = idx % maze.cols;
    const d = dist[idx]!;
    const neighbors = getOpenNeighbors(maze, c, r, allowCrackable);
    for (const n of neighbors) {
      const nIdx = n.row * maze.cols + n.col;
      if (dist[nIdx] === -1) {
        dist[nIdx] = d + 1;
        queue.push(nIdx);
      }
    }
  }
  return dist;
}

/** Checks that every cell in the maze is reachable from (0, 0). */
export function isMazeConnected(maze: Maze, allowCrackable = false): boolean {
  const dist = bfsDistances(maze, 0, 0, allowCrackable);
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] === -1) return false;
  }
  return true;
}

export interface SpawnPoint {
  col: number;
  row: number;
  x: number;
  y: number;
  angle: number;
}

/** Generates a connected maze with solid walls, optional crackable walls, paired portals, and boost pads. */
export function generateMaze(
  settings: MatchSettings,
  seed: number,
  tankCount: number,
): { maze: Maze; spawns: SpawnPoint[] } {
  const rng = new SeededRNG(seed);
  const { cols, rows } = settings;

  // Start with all walls solid
  const hWalls: WallEdge[][] = Array.from({ length: rows + 1 }, (_, r) =>
    Array.from({ length: cols }, (_, c) => makeEdge('solid', ((seed + r * 31 + c * 17) ^ 0x5f3759df) >>> 0)),
  );
  const vWalls: WallEdge[][] = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols + 1 }, (_, c) => makeEdge('solid', ((seed + r * 43 + c * 29) ^ 0x2c1b3c6d) >>> 0)),
  );

  // 1. Randomized DFS spanning tree (guarantees 100% connectivity)
  const visited = new Uint8Array(cols * rows);
  const stack: Array<{ c: number; r: number }> = [];
  const startC = rng.int(0, cols - 1);
  const startR = rng.int(0, rows - 1);
  visited[startR * cols + startC] = 1;
  stack.push({ c: startC, r: startR });

  const dirs = [
    { dc: 0, dr: -1 },
    { dc: 0, dr: 1 },
    { dc: -1, dr: 0 },
    { dc: 1, dr: 0 },
  ];

  while (stack.length > 0) {
    const cur = stack[stack.length - 1]!;
    const candidates: Array<{ nc: number; nr: number; dc: number; dr: number }> = [];
    for (const d of dirs) {
      const nc = cur.c + d.dc;
      const nr = cur.r + d.dr;
      if (nc >= 0 && nc < cols && nr >= 0 && nr < rows && visited[nr * cols + nc] === 0) {
        candidates.push({ nc, nr, dc: d.dc, dr: d.dr });
      }
    }
    if (candidates.length === 0) {
      stack.pop();
      continue;
    }
    const chosen = rng.pick(candidates);
    if (chosen.dc === 1) vWalls[cur.r]![cur.c + 1]!.kind = 'empty';
    else if (chosen.dc === -1) vWalls[cur.r]![cur.c]!.kind = 'empty';
    else if (chosen.dr === 1) hWalls[cur.r + 1]![cur.c]!.kind = 'empty';
    else if (chosen.dr === -1) hWalls[cur.r]![cur.c]!.kind = 'empty';

    visited[chosen.nr * cols + chosen.nc] = 1;
    stack.push({ c: chosen.nc, r: chosen.nr });
  }

  // 2. Braiding: remove ~26% of interior solid walls so the arena has fun tactical loops & ricochet lanes
  const interiorEdges: Array<{ horiz: boolean; r: number; c: number }> = [];
  for (let r = 1; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (hWalls[r]![c]!.kind === 'solid') interiorEdges.push({ horiz: true, r, c });
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 1; c < cols; c++) {
      if (vWalls[r]![c]!.kind === 'solid') interiorEdges.push({ horiz: false, r, c });
    }
  }
  rng.shuffle(interiorEdges);

  const braidCount = Math.floor(interiorEdges.length * 0.26);
  for (let i = 0; i < braidCount; i++) {
    const e = interiorEdges[i]!;
    if (e.horiz) hWalls[e.r]![e.c]!.kind = 'empty';
    else vWalls[e.r]![e.c]!.kind = 'empty';
  }

  // 3. Convert ~34% of remaining interior solid walls into terracotta crackable brick walls
  if (settings.enableDestructible) {
    const remainingSolid = interiorEdges.slice(braidCount);
    const crackCount = Math.max(3, Math.floor(remainingSolid.length * 0.34));
    for (let i = 0; i < crackCount && i < remainingSolid.length; i++) {
      const e = remainingSolid[i]!;
      const edge = e.horiz ? hWalls[e.r]![e.c]! : vWalls[e.r]![e.c]!;
      edge.kind = 'crackable';
      edge.hp = 2;
      edge.maxHp = 2;
    }
  }

  const maze: Maze = {
    cols,
    rows,
    cellSize: CELL_SIZE,
    wallHalf: WALL_HALF,
    hWalls,
    vWalls,
    portals: [],
    boostPads: [],
    version: 1,
    seed,
  };

  // 4. Pick well-separated spawn cells (BFS distance >= 3 where possible)
  const allCells: Array<{ c: number; r: number }> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      allCells.push({ c, r });
    }
  }
  rng.shuffle(allCells);

  const usedCells = new Set<number>();
  const spawns: SpawnPoint[] = [];

  for (let i = 0; i < tankCount; i++) {
    let bestCell = allCells[0]!;
    let bestScore = -1;

    for (const cand of allCells) {
      const key = cand.r * cols + cand.c;
      if (usedCells.has(key)) continue;

      let minDist = 999;
      if (spawns.length > 0) {
        const dists = bfsDistances(maze, cand.c, cand.r, false);
        for (const s of spawns) {
          const d = dists[s.row * cols + s.col]!;
          if (d >= 0 && d < minDist) minDist = d;
        }
      } else {
        minDist = 6;
      }

      // Prefer cells with at least 2 open exits so spawn never feels trapped
      const exits = getOpenNeighbors(maze, cand.c, cand.r, false).length;
      const exitBonus = exits >= 2 ? 1.5 : 0;
      const score = minDist + exitBonus + rng.next() * 0.25;
      if (score > bestScore) {
        bestScore = score;
        bestCell = cand;
      }
    }

    usedCells.add(bestCell.r * cols + bestCell.c);
    const open = getOpenNeighbors(maze, bestCell.c, bestCell.r, false);
    const facing = open.length > 0 ? rng.pick(open) : { dirX: 1, dirY: 0 };
    const center = cellCenter(bestCell.c, bestCell.r);
    spawns.push({
      col: bestCell.c,
      row: bestCell.r,
      x: center.x,
      y: center.y,
      angle: Math.atan2(facing.dirY, facing.dirX),
    });
  }

  // 5. Place 1 pair of glowing portals (cyan <-> magenta) on opposite sides of the arena
  if (settings.enablePortals && cols * rows >= 12) {
    const freeForPortal = allCells.filter((cell) => !usedCells.has(cell.r * cols + cell.c));
    if (freeForPortal.length >= 2) {
      const leftCandidates = freeForPortal.filter((cell) => cell.c <= Math.floor(cols / 2) - 1);
      const pA = leftCandidates.length > 0 ? rng.pick(leftCandidates) : freeForPortal[0]!;
      const distFromA = bfsDistances(maze, pA.c, pA.r, false);

      let pB = freeForPortal[1]!;
      let bestDist = -1;
      for (const cand of freeForPortal) {
        if (cand.c === pA.c && cand.r === pA.r) continue;
        const d = distFromA[cand.r * cols + cand.c]!;
        const euclid = Math.hypot(cand.c - pA.c, cand.r - pA.r);
        const s = d * 1.2 + euclid;
        if (s > bestDist) {
          bestDist = s;
          pB = cand;
        }
      }

      usedCells.add(pA.r * cols + pA.c);
      usedCells.add(pB.r * cols + pB.c);
      const ca = cellCenter(pA.c, pA.r);
      const cb = cellCenter(pB.c, pB.r);
      const portals: Portal[] = [
        { id: 0, pairId: 0, targetId: 1, col: pA.c, row: pA.r, x: ca.x, y: ca.y, radius: PORTAL_RADIUS, color: 'cyan' },
        { id: 1, pairId: 0, targetId: 0, col: pB.c, row: pB.r, x: cb.x, y: cb.y, radius: PORTAL_RADIUS, color: 'magenta' },
      ];
      maze.portals = portals;
    }
  }

  // 6. Place 1-2 yellow chevron boost pads on open corridor cells
  if (settings.enableBoostPads) {
    const padCount = cols * rows >= 40 ? 2 : 1;
    const boostPads: BoostPad[] = [];
    const freeForBoost = allCells.filter((cell) => !usedCells.has(cell.r * cols + cell.c));
    rng.shuffle(freeForBoost);

    for (const cand of freeForBoost) {
      if (boostPads.length >= padCount) break;
      const open = getOpenNeighbors(maze, cand.c, cand.r, false);
      if (open.length < 2) continue;
      // Pick a direction aligned with an open passage
      const dir = rng.pick(open);
      usedCells.add(cand.r * cols + cand.c);
      const center = cellCenter(cand.c, cand.r);
      boostPads.push({
        id: boostPads.length,
        col: cand.c,
        row: cand.r,
        x: center.x,
        y: center.y,
        dirX: dir.dirX,
        dirY: dir.dirY,
      });
    }
    maze.boostPads = boostPads;
  }

  return { maze, spawns };
}
