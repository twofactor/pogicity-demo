import { createRng } from "./rng";
import {
  BoardGenParams,
  BoardState,
  BoardTile,
  BranchDef,
  Coord,
  TileKind,
  coordKey,
} from "./types";

interface EdgeRange {
  name: "top" | "right" | "bottom" | "left";
  start: number;
  length: number;
  dir: Coord;
  outward: Coord;
}

const DEFAULT_GRID = 48;
const MIN_BRANCH_LENGTH = 4;
const MAX_BRANCH_LENGTH = 8;
const MIN_BRANCH_DEPTH = 2;
const MAX_BRANCH_DEPTH = 4;

function buildRectangleLoop(width: number, height: number): Coord[] {
  const coords: Coord[] = [];
  for (let x = 0; x < width; x += 1) {
    coords.push({ x, y: 0 });
  }
  for (let y = 1; y < height; y += 1) {
    coords.push({ x: width - 1, y });
  }
  for (let x = width - 2; x >= 0; x -= 1) {
    coords.push({ x, y: height - 1 });
  }
  for (let y = height - 2; y >= 1; y -= 1) {
    coords.push({ x: 0, y });
  }
  return coords;
}

function translateCoords(coords: Coord[], dx: number, dy: number): Coord[] {
  return coords.map((coord) => ({ x: coord.x + dx, y: coord.y + dy }));
}

function addTile(
  tiles: Record<string, BoardTile>,
  coord: Coord,
  kind: TileKind,
  encounter?: BoardTile["encounter"]
): BoardTile {
  const id = coordKey(coord.x, coord.y);
  const existing = tiles[id];
  if (existing) {
    if (existing.kind === "road" && kind !== "road") {
      existing.kind = kind;
    }
    return existing;
  }
  const tile: BoardTile = {
    id,
    coord,
    kind,
    encounter,
    next: [],
    plotId: id,
  };
  tiles[id] = tile;
  return tile;
}

function addEdge(
  tiles: Record<string, BoardTile>,
  from: Coord,
  to: Coord
): void {
  const fromTile = tiles[coordKey(from.x, from.y)];
  if (!fromTile) return;
  if (!fromTile.next.some((coord) => coord.x === to.x && coord.y === to.y)) {
    fromTile.next.push(to);
  }
}

function getEdgeRanges(width: number, height: number): EdgeRange[] {
  const top: EdgeRange = {
    name: "top",
    start: 0,
    length: width,
    dir: { x: 1, y: 0 },
    outward: { x: 0, y: -1 },
  };
  const right: EdgeRange = {
    name: "right",
    start: width,
    length: height - 1,
    dir: { x: 0, y: 1 },
    outward: { x: 1, y: 0 },
  };
  const bottom: EdgeRange = {
    name: "bottom",
    start: width + (height - 1),
    length: width - 1,
    dir: { x: -1, y: 0 },
    outward: { x: 0, y: 1 },
  };
  const left: EdgeRange = {
    name: "left",
    start: width + (height - 1) + (width - 1),
    length: height - 2,
    dir: { x: 0, y: -1 },
    outward: { x: -1, y: 0 },
  };
  return [top, right, bottom, left];
}

function inBounds(coord: Coord, gridWidth: number, gridHeight: number): boolean {
  return (
    coord.x >= 0 &&
    coord.x < gridWidth &&
    coord.y >= 0 &&
    coord.y < gridHeight
  );
}

function getRectDims(targetLength: number, rng: ReturnType<typeof createRng>) {
  const adjusted = targetLength % 2 === 0 ? targetLength : targetLength + 1;
  const sum = Math.max(10, Math.round((adjusted + 4) / 2));
  const minSide = 6;
  const maxWidth = sum - minSide;
  const width = Math.max(
    minSide,
    Math.min(maxWidth, Math.floor(sum * rng.next() * 0.3 + sum * 0.45))
  );
  const height = Math.max(minSide, sum - width);
  return { width, height, adjustedLength: adjusted };
}

function tryAddBranch(
  mainLoop: Coord[],
  edge: EdgeRange,
  rng: ReturnType<typeof createRng>,
  tiles: Record<string, BoardTile>,
  occupied: Set<string>,
  gridWidth: number,
  gridHeight: number
): BranchDef | null {
  if (edge.length < MIN_BRANCH_LENGTH + 3) return null;
  const maxLen = Math.min(MAX_BRANCH_LENGTH, edge.length - 2);
  const branchLength = rng.int(MIN_BRANCH_LENGTH, Math.max(MIN_BRANCH_LENGTH, maxLen));
  const maxEntryOffset = edge.length - branchLength - 1;
  if (maxEntryOffset <= 1) return null;
  const entryOffset = rng.int(1, maxEntryOffset - 1);
  const entryIndex = edge.start + entryOffset;
  const exitIndex = entryIndex + branchLength;
  if (exitIndex >= edge.start + edge.length) return null;

  const entry = mainLoop[entryIndex];
  const exit = mainLoop[exitIndex];
  const depth = rng.int(MIN_BRANCH_DEPTH, MAX_BRANCH_DEPTH);

  const path: Coord[] = [entry];
  for (let i = 1; i <= depth; i += 1) {
    path.push({
      x: entry.x + edge.outward.x * i,
      y: entry.y + edge.outward.y * i,
    });
  }
  for (let i = 1; i <= branchLength; i += 1) {
    path.push({
      x: entry.x + edge.outward.x * depth + edge.dir.x * i,
      y: entry.y + edge.outward.y * depth + edge.dir.y * i,
    });
  }
  for (let i = depth - 1; i >= 0; i -= 1) {
    path.push({
      x: entry.x + edge.dir.x * branchLength + edge.outward.x * i,
      y: entry.y + edge.dir.y * branchLength + edge.outward.y * i,
    });
  }

  if (path[path.length - 1].x !== exit.x || path[path.length - 1].y !== exit.y) {
    return null;
  }

  for (let i = 1; i < path.length - 1; i += 1) {
    const coord = path[i];
    const key = coordKey(coord.x, coord.y);
    if (!inBounds(coord, gridWidth, gridHeight)) return null;
    if (occupied.has(key)) return null;
  }

  for (let i = 1; i < path.length - 1; i += 1) {
    const coord = path[i];
    addTile(tiles, coord, "road");
    occupied.add(coordKey(coord.x, coord.y));
  }

  for (let i = 0; i < path.length - 1; i += 1) {
    addEdge(tiles, path[i], path[i + 1]);
  }

  const entryTile = tiles[coordKey(entry.x, entry.y)];
  if (entryTile) {
    entryTile.kind = "junction";
  }

  return { entryIndex, exitIndex, path };
}

export function generateBoard(params: BoardGenParams): BoardState {
  const rng = createRng(params.seed);
  const gridWidth = params.gridWidth ?? DEFAULT_GRID;
  const gridHeight = params.gridHeight ?? DEFAULT_GRID;
  const growthMinPercent = params.growthMinPercent ?? 0.1;
  const growthMaxPercent = params.growthMaxPercent ?? 0.2;
  const eventEvery = rng.int(params.minEventEvery, params.maxEventEvery);

  const { width, height } = getRectDims(params.loopLength, rng);
  const loop = buildRectangleLoop(width, height);
  const offsetX = Math.floor((gridWidth - width) / 2);
  const offsetY = Math.floor((gridHeight - height) / 2);
  const translatedLoop = translateCoords(loop, offsetX, offsetY);

  const tiles: Record<string, BoardTile> = {};
  const occupied = new Set<string>();

  translatedLoop.forEach((coord, index) => {
    const kind: TileKind = index === 0 ? "start" : "road";
    addTile(tiles, coord, kind);
    occupied.add(coordKey(coord.x, coord.y));
  });

  for (let i = 0; i < translatedLoop.length; i += 1) {
    const from = translatedLoop[i];
    const to = translatedLoop[(i + 1) % translatedLoop.length];
    addEdge(tiles, from, to);
  }

  const edges = getEdgeRanges(width, height);
  const branches: BranchDef[] = [];
  const junctions: Coord[] = [];
  const branchTarget = Math.max(1, params.junctionCount);

  let attempts = 0;
  while (branches.length < branchTarget && attempts < branchTarget * 10) {
    attempts += 1;
    const edge = rng.pick(edges);
    const branch = tryAddBranch(
      translatedLoop,
      edge,
      rng,
      tiles,
      occupied,
      gridWidth,
      gridHeight
    );
    if (branch) {
      branches.push(branch);
      junctions.push(translatedLoop[branch.entryIndex]);
    }
  }

  return {
    seed: params.seed,
    gridWidth,
    gridHeight,
    tiles,
    loop: translatedLoop,
    junctions,
    branches,
    start: translatedLoop[0],
    actualLoopLength: translatedLoop.length,
    eventEvery,
    growthMinPercent,
    growthMaxPercent,
  };
}
