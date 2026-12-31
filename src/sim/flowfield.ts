import { cellCenter, getOpenNeighbors } from './maze';
import type { Maze } from './types';

export interface FlowField {
  mazeVersion: number;
  cols: number;
  rows: number;
  dist: Float32Array;
  nextCell: Int32Array; // cell index to move to, or -1 if at goal / unreachable
  viaCrackable: Uint8Array;
  viaPortal: Uint8Array;
}

/**
 * Computes a weighted Dijkstra Flow Field from target cell `(goalCol, goalRow)` to every cell in the maze.
 * Supports portals as low-cost shortcuts and optionally routes through crackable walls.
 */
export function computeFlowField(
  maze: Maze,
  goalCol: number,
  goalRow: number,
  crackableCost = 2.4,
): FlowField {
  const { cols, rows } = maze;
  const total = cols * rows;
  const dist = new Float32Array(total).fill(Infinity);
  const nextCell = new Int32Array(total).fill(-1);
  const viaCrackable = new Uint8Array(total);
  const viaPortal = new Uint8Array(total);

  const boostSet = new Set<number>();
  for (const pad of maze.boostPads) {
    boostSet.add(pad.row * cols + pad.col);
  }

  const portalByCell = new Map<number, number>();
  for (const p of maze.portals) {
    const dest = maze.portals.find((o) => o.id === p.targetId);
    if (dest) {
      portalByCell.set(p.row * cols + p.col, dest.row * cols + dest.col);
    }
  }

  const goalIdx = goalRow * cols + goalCol;
  dist[goalIdx] = 0;

  // Small graph (<= 150 nodes): simple priority array is ultra fast & GC-light
  const open: number[] = [goalIdx];
  const visited = new Uint8Array(total);

  while (open.length > 0) {
    // Extract min
    let bestPos = 0;
    let bestD = dist[open[0]!]!;
    for (let i = 1; i < open.length; i++) {
      const d = dist[open[i]!]!;
      if (d < bestD) {
        bestD = d;
        bestPos = i;
      }
    }
    const cur = open[bestPos]!;
    open[bestPos] = open[open.length - 1]!;
    open.pop();

    if (visited[cur]) continue;
    visited[cur] = 1;

    const r = Math.floor(cur / cols);
    const c = cur % cols;
    const baseD = dist[cur]!;

    // Reverse edges: neighbors that can step INTO `cur`
    const neighbors = getOpenNeighbors(maze, c, r, Number.isFinite(crackableCost));
    for (const n of neighbors) {
      const nIdx = n.row * cols + n.col;
      if (visited[nIdx]) continue;
      let stepCost = n.crackable ? crackableCost : 1.0;
      if (!n.crackable && boostSet.has(nIdx)) stepCost = 0.78;
      const cand = baseD + stepCost;
      if (cand < dist[nIdx]!) {
        dist[nIdx] = cand;
        nextCell[nIdx] = cur;
        viaCrackable[nIdx] = n.crackable ? 1 : 0;
        viaPortal[nIdx] = 0;
        open.push(nIdx);
      }
    }

    // Portal shortcut: if another portal exits at `cur`, stepping into that portal leads to `cur`
    const linked = portalByCell.get(cur);
    if (linked !== undefined && !visited[linked]) {
      const cand = baseD + 0.55;
      if (cand < dist[linked]!) {
        dist[linked] = cand;
        nextCell[linked] = cur;
        viaCrackable[linked] = 0;
        viaPortal[linked] = 1;
        open.push(linked);
      }
    }
  }

  return {
    mazeVersion: maze.version,
    cols,
    rows,
    dist,
    nextCell,
    viaCrackable,
    viaPortal,
  };
}

/** Returns the world coordinates of the next waypoint along a flow field. */
export function getFlowWaypoint(
  maze: Maze,
  field: FlowField,
  col: number,
  row: number,
): { x: number; y: number; viaCrackable: boolean; viaPortal: boolean } | null {
  const idx = row * maze.cols + col;
  const nxt = field.nextCell[idx];
  if (nxt === undefined || nxt < 0) return null;
  const nr = Math.floor(nxt / maze.cols);
  const nc = nxt % maze.cols;
  const center = cellCenter(nc, nr, maze.cellSize);
  return {
    x: center.x,
    y: center.y,
    viaCrackable: field.viaCrackable[idx] === 1,
    viaPortal: field.viaPortal[idx] === 1,
  };
}
