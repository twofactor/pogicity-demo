"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { PhaserGameHandle } from "../game/phaser/PhaserGame";
import {
  GridCell,
  TileType,
  ToolType,
  Direction,
  GRID_WIDTH,
  GRID_HEIGHT,
  CharacterType,
  Character,
} from "../game/types";
import { BUILDINGS, getBuilding, getBuildingFootprint } from "@/app/data/buildings";
import {
  ROAD_SEGMENT_SIZE,
  RoadConnection,
  getSegmentType,
  generateRoadPattern,
} from "../game/roadUtils";
import Modal from "../ui/Modal";
import { playDoubleClickSound } from "@/app/utils/sounds";
import { generateBoard } from "@/app/lib/roguelike/boardGenerator";
import { createRng } from "@/app/lib/roguelike/rng";
import {
  BoardState,
  Coord,
  EncounterType,
  coordKey,
} from "@/app/lib/roguelike/types";
import { loadSeedState, saveSeedState } from "@/app/lib/roguelike/persistence";

const PhaserGame = dynamic(() => import("../game/phaser/PhaserGame"), {
  ssr: false,
  loading: () => (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: "100%",
        color: "white",
        fontSize: 18,
      }}
    >
      Loading game...
    </div>
  ),
});

const START_LOOP_LENGTH = 40;
const START_JUNCTIONS = 3;
const EVENT_MIN = 3;
const EVENT_MAX = 5;
const GROWTH_MIN = 0.1;
const GROWTH_MAX = 0.2;
const DIFFICULTY_TIER = 1;

const STARTING_HP = 100;
const STARTING_MANA = 50;
const LOOP_RESTORE_PERCENT = 0.3;
const MAX_BUILDING_LEVEL = 4;

const SEGMENT_GRID_WIDTH = Math.floor(GRID_WIDTH / ROAD_SEGMENT_SIZE);
const SEGMENT_GRID_HEIGHT = Math.floor(GRID_HEIGHT / ROAD_SEGMENT_SIZE);
const PASSENGER_OFFSETS = [
  { x: -0.15, y: 0.1 },
  { x: 0.15, y: 0.1 },
  { x: 0, y: -0.1 },
];

const toGridCoord = (coord: Coord): Coord => ({
  x: coord.x * ROAD_SEGMENT_SIZE + 1,
  y: coord.y * ROAD_SEGMENT_SIZE + 1,
});

const STARTING_INVENTORY = {
  upgrades: [
    {
      name: "Meter Upgrade",
      detail: "+5% fare income",
      tier: 1,
      icon: "/roguelike/item_meter_upgrade.png",
    },
    {
      name: "Soft Suspension",
      detail: "+1 comfort on long routes",
      tier: 1,
      icon: "/roguelike/item_soft_suspension.png",
    },
  ],
  trunk: [
    {
      name: "Spare Tire",
      detail: "Negate 1 breakdown",
      count: 1,
      icon: "/roguelike/item_spare_tire.png",
    },
    {
      name: "Energy Drink",
      detail: "Recover 5 fuel",
      count: 2,
      icon: "/roguelike/item_energy_drink.png",
    },
  ],
  relics: [
    {
      name: "Lucky Dash Idol",
      detail: "+1 luck on pickup rolls",
      icon: "/roguelike/relic_lucky_idol.png",
    },
  ],
};

type BuildingPlacement = {
  id: string;
  name: string;
  origin: Coord;
  footprint: { width: number; height: number };
  orientation: Direction;
  frontTiles: Coord[];
  frontKeys: string[];
  level: number;
};

type PassengerGroup = {
  buildingIndex: number;
  passengers: Character[];
};
type PassengerTransfer = {
  from: { x: number; y: number };
  to: { x: number; y: number };
  characterType: CharacterType;
};
type PassengerStopEvent = {
  pickedUp: number;
  droppedOff: number;
  transfers: PassengerTransfer[];
};

type InventoryTooltip = {
  name: string;
  detail?: string;
  icon?: string;
  extra?: string;
};

type GearSlot = "engine" | "armor" | "gadget";

type TacticId = "balanced" | "offensive" | "defensive";

type GearItem = {
  id: string;
  name: string;
  slot: GearSlot;
  attack?: number;
  defense?: number;
  maxHp?: number;
  attackSpeed?: number;
  critChance?: number;
  critMultiplier?: number;
  lifesteal?: number;
  bleedChance?: number;
  bleedDamage?: number;
  bleedDuration?: number;
  unlocksTactics?: TacticId[];
};

type Combatant = {
  name: string;
  hp: number;
  maxHp: number;
  attack: number;
  defense: number;
  attackSpeed: number;
  critChance: number;
  critMultiplier: number;
  lifesteal: number;
  bleedChance: number;
  bleedDamage: number;
  bleedDuration: number;
};

type CombatState = {
  isActive: boolean;
  phase: "running" | "reward" | "done";
  enemies: Combatant[];
  playerHp: number;
  playerGauge: number;
  enemyGauges: number[];
  playerBleed: number;
  enemyBleeds: number[];
  bleedTimer: number;
  round: number;
  log: string[];
  reward?: GearItem;
  victory: boolean;
};

const BUILDING_POOL_SMALL = Object.values(BUILDINGS)
  .filter(
    (building) =>
      building.category !== "props" &&
      building.category !== "christmas" &&
      !building.isDecoration &&
      building.footprint.width <= 2 &&
      building.footprint.height <= 2
  )
  .map((building) => building.id);

const BUILDING_POOL_LARGE = Object.values(BUILDINGS)
  .filter(
    (building) =>
      building.category !== "props" &&
      building.category !== "christmas" &&
      !building.isDecoration &&
      building.footprint.width <= 3 &&
      building.footprint.height <= 3
  )
  .map((building) => building.id);

const BACKDROP_COMMERCIAL_IDS = new Set([
  "magicpath-office",
  "general-intelligence-office",
  "ease-health",
  "palo-alto-office-center",
]);

const COMMERCIAL_POOL = Object.values(BUILDINGS)
  .filter(
    (building) =>
      building.category === "commercial" &&
      BACKDROP_COMMERCIAL_IDS.has(building.id) &&
      !building.isDecoration &&
      (building.footprint.width >= 3 || building.footprint.height >= 3)
  )
  .map((building) => building.id);

const PROP_POOL_SMALL = Object.values(BUILDINGS)
  .filter(
    (building) =>
      building.category === "props" &&
      !building.isDecoration &&
      building.footprint.width <= 2 &&
      building.footprint.height <= 2
  )
  .map((building) => building.id);

const TREE_BUSH_POOL = PROP_POOL_SMALL.filter((id) =>
  /(tree|bush|shrub|plant)/i.test(id)
);

const PLAZA_PROP_POOL = PROP_POOL_SMALL.filter((id) =>
  /(fountain|bench|table|statue)/i.test(id)
);

const pickUpgradeVariant = (
  current: BuildingPlacement,
  seed: string,
  nextLevel: number
): { id: string; name: string } | null => {
  const candidates = Object.values(BUILDINGS).filter((building) => {
    if (
      building.category === "props" ||
      building.category === "christmas" ||
      building.isDecoration
    ) {
      return false;
    }
    const footprint = getBuildingFootprint(building, current.orientation);
    return (
      footprint.width === current.footprint.width &&
      footprint.height === current.footprint.height
    );
  });
  if (candidates.length === 0) return null;
  const rng = createRng(
    `${seed}-upgrade-${current.origin.x},${current.origin.y}-${nextLevel}`
  );
  const options = candidates.filter((building) => building.id !== current.id);
  const picked = rng.pick(options.length > 0 ? options : candidates);
  return { id: picked.id, name: picked.name };
};

const TACTICS: Record<
  TacticId,
  {
    label: string;
    attack: number;
    defense: number;
    speed: number;
    crit: number;
    description: string;
  }
> = {
  balanced: {
    label: "Balanced",
    attack: 1,
    defense: 1,
    speed: 1,
    crit: 1,
    description: "Steady driving, no bonuses.",
  },
  offensive: {
    label: "Offensive",
    attack: 1.2,
    defense: 0.85,
    speed: 1.1,
    crit: 1.15,
    description: "Press the advantage for more damage.",
  },
  defensive: {
    label: "Defensive",
    attack: 0.85,
    defense: 1.3,
    speed: 0.9,
    crit: 0.9,
    description: "Play it safe and absorb hits.",
  },
};

const BASE_PLAYER_STATS = {
  attack: 8,
  defense: 4,
  maxHp: STARTING_HP,
  attackSpeed: 1,
  critChance: 0.05,
  critMultiplier: 1.5,
  lifesteal: 0,
  bleedChance: 0,
  bleedDamage: 2,
  bleedDuration: 3,
};

const STARTING_GEAR: Record<GearSlot, GearItem | null> = {
  engine: {
    id: "street-ecu",
    name: "Street ECU",
    slot: "engine",
    attack: 3,
    attackSpeed: 0.1,
    critChance: 0.03,
    unlocksTactics: ["offensive"],
  },
  armor: {
    id: "reinforced-bumper",
    name: "Reinforced Bumper",
    slot: "armor",
    defense: 2,
    maxHp: 10,
    unlocksTactics: ["defensive"],
  },
  gadget: null,
};

const GEAR_REWARDS: GearItem[] = [
  {
    id: "turbo-kit",
    name: "Turbo Kit",
    slot: "engine",
    attack: 4,
    attackSpeed: 0.15,
    unlocksTactics: ["offensive"],
  },
  {
    id: "armored-plate",
    name: "Armored Plate",
    slot: "armor",
    defense: 4,
    maxHp: 15,
    unlocksTactics: ["defensive"],
  },
  {
    id: "fleet-radio",
    name: "Fleet Radio",
    slot: "gadget",
    attack: 2,
    defense: 2,
    critChance: 0.05,
    unlocksTactics: ["balanced"],
  },
  {
    id: "lucky-charm",
    name: "Lucky Charm",
    slot: "gadget",
    maxHp: 10,
    critChance: 0.08,
    critMultiplier: 0.2,
  },
  {
    id: "siphon-kit",
    name: "Siphon Kit",
    slot: "gadget",
    lifesteal: 0.08,
  },
  {
    id: "bleed-tires",
    name: "Bleed Tires",
    slot: "engine",
    attack: 2,
    bleedChance: 0.25,
    bleedDamage: 3,
    bleedDuration: 3,
  },
];
const isRoadCell = (cell: GridCell | undefined): boolean =>
  !!cell && (cell.type === TileType.Road || cell.type === TileType.Asphalt);

const cloneGrid = (grid: GridCell[][]): GridCell[][] =>
  grid.map((row) => row.map((cell) => ({ ...cell })));

const gridKey = (x: number, y: number): string => `${x},${y}`;

const computeEnclosedRegions = (grid: GridCell[][]): Coord[][] => {
  const height = grid.length;
  const width = grid[0]?.length ?? 0;
  if (width === 0 || height === 0) return [];
  const visited = Array.from({ length: height }, () =>
    Array.from({ length: width }, () => false)
  );
  const isGrass = (x: number, y: number) =>
    grid[y]?.[x]?.type === TileType.Grass;

  const queue: Coord[] = [];
  const pushIfGrass = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    if (visited[y][x]) return;
    if (!isGrass(x, y)) return;
    visited[y][x] = true;
    queue.push({ x, y });
  };

  for (let x = 0; x < width; x += 1) {
    pushIfGrass(x, 0);
    pushIfGrass(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    pushIfGrass(0, y);
    pushIfGrass(width - 1, y);
  }

  for (let index = 0; index < queue.length; index += 1) {
    const { x, y } = queue[index];
    pushIfGrass(x + 1, y);
    pushIfGrass(x - 1, y);
    pushIfGrass(x, y + 1);
    pushIfGrass(x, y - 1);
  }

  const regions: Coord[][] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (visited[y][x] || !isGrass(x, y)) continue;
      const region: Coord[] = [];
      const regionQueue: Coord[] = [{ x, y }];
      visited[y][x] = true;
      for (let idx = 0; idx < regionQueue.length; idx += 1) {
        const node = regionQueue[idx];
        region.push(node);
        const neighbors = [
          { x: node.x + 1, y: node.y },
          { x: node.x - 1, y: node.y },
          { x: node.x, y: node.y + 1 },
          { x: node.x, y: node.y - 1 },
        ];
        neighbors.forEach((neighbor) => {
          if (
            neighbor.x < 0 ||
            neighbor.y < 0 ||
            neighbor.x >= width ||
            neighbor.y >= height
          ) {
            return;
          }
          if (visited[neighbor.y][neighbor.x]) return;
          if (!isGrass(neighbor.x, neighbor.y)) return;
          visited[neighbor.y][neighbor.x] = true;
          regionQueue.push(neighbor);
        });
      }
      regions.push(region);
    }
  }

  return regions;
};

const collectFrontTiles = (
  grid: GridCell[][],
  board: BoardState,
  originX: number,
  originY: number,
  footprint: { width: number; height: number },
  side: "north" | "south" | "east" | "west"
): Coord[] => {
  const tiles: Coord[] = [];
  const seen = new Set<string>();
  const addFront = (x: number, y: number) => {
    if (!isRoadCell(grid[y]?.[x])) return;
    const bx = Math.floor(x / ROAD_SEGMENT_SIZE);
    const by = Math.floor(y / ROAD_SEGMENT_SIZE);
    const key = coordKey(bx, by);
    if (!board.tiles[key] || seen.has(key)) return;
    seen.add(key);
    tiles.push({ x: bx, y: by });
  };

  if (side === "north") {
    const y = originY + footprint.height;
    for (let dx = 0; dx < footprint.width; dx += 1) {
      addFront(originX + dx, y);
    }
  } else if (side === "south") {
    const y = originY - 1;
    for (let dx = 0; dx < footprint.width; dx += 1) {
      addFront(originX + dx, y);
    }
  } else if (side === "west") {
    const x = originX + footprint.width;
    for (let dy = 0; dy < footprint.height; dy += 1) {
      addFront(x, originY + dy);
    }
  } else {
    const x = originX - 1;
    for (let dy = 0; dy < footprint.height; dy += 1) {
      addFront(x, originY + dy);
    }
  }

  return tiles;
};

const placeBuildings = (
  baseGrid: GridCell[][],
  board: BoardState,
  rng: ReturnType<typeof createRng>
): { grid: GridCell[][]; buildings: BuildingPlacement[] } => {
  const grid = cloneGrid(baseGrid);
  const roadTiles = Object.values(board.tiles);
  const buildings: BuildingPlacement[] = [];
  const targetBuildings = Math.max(
    8,
    Math.floor(roadTiles.length * 0.85)
  );
  const sides: Array<"north" | "south" | "east" | "west"> = [
    "north",
    "south",
    "east",
    "west",
  ];
  const orientationBySide: Record<
    "north" | "south" | "east" | "west",
    Direction
  > = {
    north: Direction.Down,
    south: Direction.Up,
    east: Direction.Left,
    west: Direction.Right,
  };

  let attempts = 0;
  while (buildings.length < targetBuildings && attempts < targetBuildings * 80) {
    attempts += 1;
    const pool =
      BUILDING_POOL_SMALL.length > 0 && rng.next() < 0.7
        ? BUILDING_POOL_SMALL
        : BUILDING_POOL_LARGE;
    if (pool.length === 0) break;
    const roadTile = rng.pick(roadTiles);
    const side = rng.pick(sides);
    const buildingId = rng.pick(pool);
    const building = getBuilding(buildingId);
    if (!building) continue;
    const orientation = orientationBySide[side];
    const footprint = getBuildingFootprint(building, orientation);

    const segmentOriginX = roadTile.coord.x * ROAD_SEGMENT_SIZE;
    const segmentOriginY = roadTile.coord.y * ROAD_SEGMENT_SIZE;
    const offsetX = Math.floor((ROAD_SEGMENT_SIZE - footprint.width) / 2);
    const offsetY = Math.floor((ROAD_SEGMENT_SIZE - footprint.height) / 2);

    let originX = segmentOriginX;
    let originY = segmentOriginY;
    if (side === "north") {
      originX = segmentOriginX + offsetX;
      originY = segmentOriginY - footprint.height;
    } else if (side === "south") {
      originX = segmentOriginX + offsetX;
      originY = segmentOriginY + ROAD_SEGMENT_SIZE;
    } else if (side === "west") {
      originX = segmentOriginX - footprint.width;
      originY = segmentOriginY + offsetY;
    } else {
      originX = segmentOriginX + ROAD_SEGMENT_SIZE;
      originY = segmentOriginY + offsetY;
    }

    if (
      originX < 0 ||
      originY < 0 ||
      originX + footprint.width > GRID_WIDTH ||
      originY + footprint.height > GRID_HEIGHT
    ) {
      continue;
    }

    let fits = true;
    for (let dy = 0; dy < footprint.height && fits; dy += 1) {
      for (let dx = 0; dx < footprint.width; dx += 1) {
        const cell = grid[originY + dy]?.[originX + dx];
        if (!cell || cell.type !== TileType.Grass) {
          fits = false;
          break;
        }
      }
    }
    if (!fits) continue;

    const frontTiles = collectFrontTiles(
      grid,
      board,
      originX,
      originY,
      footprint,
      side
    );
    if (frontTiles.length === 0) continue;

    for (let dy = 0; dy < footprint.height; dy += 1) {
      for (let dx = 0; dx < footprint.width; dx += 1) {
        const cell = grid[originY + dy]?.[originX + dx];
        if (!cell) continue;
        cell.type = TileType.Building;
        cell.buildingId = buildingId;
        cell.buildingOrientation = orientation;
        cell.originX = originX;
        cell.originY = originY;
        cell.isOrigin = dx === 0 && dy === 0;
      }
    }

    buildings.push({
      id: buildingId,
      name: building.name,
      origin: { x: originX, y: originY },
      footprint,
      orientation,
      frontTiles,
      frontKeys: frontTiles.map((tile) => coordKey(tile.x, tile.y)),
      level: 1,
    });
  }

  return { grid, buildings };
};

const placePropAt = (
  grid: GridCell[][],
  placements: BuildingPlacement[],
  buildingId: string,
  originX: number,
  originY: number,
  regionSet?: Set<string>
): boolean => {
  const building = getBuilding(buildingId);
  if (!building) return false;
  const orientation = Direction.Down;
  const footprint = getBuildingFootprint(building, orientation);
  if (
    originX < 0 ||
    originY < 0 ||
    originX + footprint.width > GRID_WIDTH ||
    originY + footprint.height > GRID_HEIGHT
  ) {
    return false;
  }
  for (let dy = 0; dy < footprint.height; dy += 1) {
    for (let dx = 0; dx < footprint.width; dx += 1) {
      const cell = grid[originY + dy]?.[originX + dx];
      if (!cell || cell.type !== TileType.Grass) {
        return false;
      }
      if (regionSet && !regionSet.has(gridKey(originX + dx, originY + dy))) {
        return false;
      }
    }
  }

  for (let dy = 0; dy < footprint.height; dy += 1) {
    for (let dx = 0; dx < footprint.width; dx += 1) {
      const cell = grid[originY + dy]?.[originX + dx];
      if (!cell) continue;
      cell.type = TileType.Building;
      cell.buildingId = buildingId;
      cell.buildingOrientation = orientation;
      cell.originX = originX;
      cell.originY = originY;
      cell.isOrigin = dx === 0 && dy === 0;
    }
  }

  placements.push({
    id: buildingId,
    name: building.name,
    origin: { x: originX, y: originY },
    footprint,
    orientation,
    frontTiles: [],
    frontKeys: [],
    level: 1,
  });
  return true;
};

const placeGreeneryBetweenBuildings = (
  baseGrid: GridCell[][],
  rng: ReturnType<typeof createRng>,
  placements: BuildingPlacement[],
  excludedKeys?: Set<string>
): GridCell[][] => {
  const pool = TREE_BUSH_POOL.length > 0 ? TREE_BUSH_POOL : PROP_POOL_SMALL;
  if (pool.length === 0) return baseGrid;
  const grid = cloneGrid(baseGrid);

  const hasNeighborFeature = (x: number, y: number) => {
    const neighbors = [
      { x: x + 1, y },
      { x: x - 1, y },
      { x, y: y + 1 },
      { x, y: y - 1 },
    ];
    return neighbors.some(({ x: nx, y: ny }) => {
      const cell = grid[ny]?.[nx];
      if (!cell) return false;
      return cell.type === TileType.Road || cell.type === TileType.Building;
    });
  };

  for (let y = 0; y < GRID_HEIGHT; y += 1) {
    for (let x = 0; x < GRID_WIDTH; x += 1) {
      if (excludedKeys?.has(gridKey(x, y))) continue;
      const cell = grid[y]?.[x];
      if (!cell || cell.type !== TileType.Grass) continue;
      if (!hasNeighborFeature(x, y)) continue;
      if (rng.next() > 0.18) continue;
      const buildingId = rng.pick(pool);
      const building = getBuilding(buildingId);
      if (!building) continue;
      const footprint = getBuildingFootprint(building, Direction.Down);
      if (excludedKeys) {
        let blocked = false;
        for (let dy = 0; dy < footprint.height; dy += 1) {
          for (let dx = 0; dx < footprint.width; dx += 1) {
            if (excludedKeys.has(gridKey(x + dx, y + dy))) {
              blocked = true;
              break;
            }
          }
          if (blocked) break;
        }
        if (blocked) continue;
      }
      const placed = placePropAt(grid, placements, buildingId, x, y);
      if (placed) {
        x += Math.max(0, footprint.width - 1);
      }
    }
  }

  return grid;
};

const decorateSideLoopInteriors = (
  baseGrid: GridCell[][],
  rng: ReturnType<typeof createRng>,
  regions: Coord[][],
  placements: BuildingPlacement[]
): GridCell[][] => {
  if (regions.length === 0) return baseGrid;
  const greeneryPool =
    TREE_BUSH_POOL.length > 0 ? TREE_BUSH_POOL : PROP_POOL_SMALL;
  const plazaPool =
    PLAZA_PROP_POOL.length > 0 ? PLAZA_PROP_POOL : greeneryPool;
  if (greeneryPool.length === 0) return baseGrid;
  const grid = cloneGrid(baseGrid);

  regions.forEach((region) => {
    const regionSet = new Set(region.map((coord) => gridKey(coord.x, coord.y)));
    region.forEach((coord) => {
      const cell = grid[coord.y]?.[coord.x];
      if (!cell || cell.type !== TileType.Grass) return;
      const roll = rng.next();
      const usePlaza = roll < 0.02;
      const useGreen = roll >= 0.02 && roll < 0.12;
      if (!usePlaza && !useGreen) return;
      const pool = usePlaza ? plazaPool : greeneryPool;
      const buildingId = rng.pick(pool);
      placePropAt(
        grid,
        placements,
        buildingId,
        coord.x,
        coord.y,
        regionSet
      );
    });
  });

  return grid;
};

const fillOuterCommercial = (
  baseGrid: GridCell[][],
  board: BoardState,
  rng: ReturnType<typeof createRng>,
  placements: BuildingPlacement[],
  excludedKeys?: Set<string>
): GridCell[][] => {
  if (COMMERCIAL_POOL.length === 0) return baseGrid;
  const grid = cloneGrid(baseGrid);
  const segmentOrigins = Object.values(board.tiles).map((tile) => ({
    originX: tile.coord.x * ROAD_SEGMENT_SIZE,
    originY: tile.coord.y * ROAD_SEGMENT_SIZE,
  }));
  let minX = GRID_WIDTH;
  let maxX = 0;
  let minY = GRID_HEIGHT;
  let maxY = 0;
  segmentOrigins.forEach(({ originX, originY }) => {
    minX = Math.min(minX, originX);
    minY = Math.min(minY, originY);
    maxX = Math.max(maxX, originX + ROAD_SEGMENT_SIZE - 1);
    maxY = Math.max(maxY, originY + ROAD_SEGMENT_SIZE - 1);
  });
  const innerMinX = Math.max(0, minX - ROAD_SEGMENT_SIZE);
  const innerMinY = Math.max(0, minY - ROAD_SEGMENT_SIZE);
  const innerMaxX = Math.min(GRID_WIDTH - 1, maxX + ROAD_SEGMENT_SIZE);
  const innerMaxY = Math.min(GRID_HEIGHT - 1, maxY + ROAD_SEGMENT_SIZE);
  const commercialSet = new Set(COMMERCIAL_POOL);

  const tryPlace = (originX: number, originY: number, buildingId: string) => {
    const building = getBuilding(buildingId);
    if (!building) return false;
    const orientations = building.supportsRotation
      ? [Direction.Down, Direction.Up, Direction.Left, Direction.Right]
      : [Direction.Down];
    for (let i = orientations.length - 1; i > 0; i -= 1) {
      const j = rng.int(0, i);
      [orientations[i], orientations[j]] = [orientations[j], orientations[i]];
    }
    const spacing = rng.int(1, 2);

    for (const orientation of orientations) {
      const footprint = getBuildingFootprint(building, orientation);
      if (
        originX < 0 ||
        originY < 0 ||
        originX + footprint.width > GRID_WIDTH ||
        originY + footprint.height > GRID_HEIGHT
      ) {
        continue;
      }
      let blocked = false;
      for (let dy = 0; dy < footprint.height; dy += 1) {
        for (let dx = 0; dx < footprint.width; dx += 1) {
          const cell = grid[originY + dy]?.[originX + dx];
          if (!cell || cell.type !== TileType.Grass) {
            blocked = true;
            break;
          }
          if (
            excludedKeys &&
            excludedKeys.has(gridKey(originX + dx, originY + dy))
          ) {
            blocked = true;
            break;
          }
        }
        if (blocked) break;
      }
      if (blocked) continue;
      for (let dy = -spacing; dy < footprint.height + spacing; dy += 1) {
        for (let dx = -spacing; dx < footprint.width + spacing; dx += 1) {
          const cell = grid[originY + dy]?.[originX + dx];
          if (!cell) continue;
          if (cell.type === TileType.Building && cell.buildingId) {
            if (commercialSet.has(cell.buildingId)) {
              blocked = true;
              break;
            }
          }
        }
        if (blocked) break;
      }
      if (blocked) continue;

      for (let dy = 0; dy < footprint.height; dy += 1) {
        for (let dx = 0; dx < footprint.width; dx += 1) {
          const cell = grid[originY + dy]?.[originX + dx];
          if (!cell) continue;
          cell.type = TileType.Building;
          cell.buildingId = buildingId;
          cell.buildingOrientation = orientation;
          cell.originX = originX;
          cell.originY = originY;
          cell.isOrigin = dx === 0 && dy === 0;
        }
      }

      placements.push({
        id: buildingId,
        name: building.name,
        origin: { x: originX, y: originY },
        footprint,
        orientation,
        frontTiles: [],
        frontKeys: [],
        level: 1,
      });
      return true;
    }

    return false;
  };

  for (let y = 0; y < GRID_HEIGHT; y += 1) {
    for (let x = 0; x < GRID_WIDTH; x += 1) {
      const cell = grid[y]?.[x];
      if (!cell || cell.type !== TileType.Grass) continue;
      if (excludedKeys?.has(gridKey(x, y))) continue;
      const dx =
        x < innerMinX ? innerMinX - x : x > innerMaxX ? x - innerMaxX : 0;
      const dy =
        y < innerMinY ? innerMinY - y : y > innerMaxY ? y - innerMaxY : 0;
      const distance = Math.max(dx, dy);
      const density =
        distance <= ROAD_SEGMENT_SIZE * 2
          ? 0.9
          : distance <= ROAD_SEGMENT_SIZE * 4
            ? 0.82
            : 0.75;
      if (rng.next() > density) continue;
      const buildingId = rng.pick(COMMERCIAL_POOL);
      const placed = tryPlace(x, y, buildingId);
      if (placed) {
        // Skip a bit to reduce overlap checks
        x += 1;
      }
    }
  }

  return grid;
};

const createEmptyGrid = (): GridCell[][] =>
  Array.from({ length: GRID_HEIGHT }, (_, y) =>
    Array.from({ length: GRID_WIDTH }, (_, x) => ({
      type: TileType.Grass,
      x,
      y,
      isOrigin: false,
    }))
  );

const encounterRoll = (rng: ReturnType<typeof createRng>): EncounterType => {   
  const roll = rng.next();
  if (roll < 0.55) return "battle";
  if (roll < 0.7) return "event";
  if (roll < 0.82) return "shop";
  if (roll < 0.92) return "minigame";
  return "empty";
};

const buildGridFromBoard = (board: BoardState): GridCell[][] => {
  const grid = createEmptyGrid();
  const segmentOrigins = Object.values(board.tiles)
    .map((tile) => ({
      tile,
      originX: tile.coord.x * ROAD_SEGMENT_SIZE,
      originY: tile.coord.y * ROAD_SEGMENT_SIZE,
    }))
    .filter(
      ({ originX, originY }) =>
        originX >= 0 &&
        originY >= 0 &&
        originX + ROAD_SEGMENT_SIZE <= GRID_WIDTH &&
        originY + ROAD_SEGMENT_SIZE <= GRID_HEIGHT
    );
  const originSet = new Set(
    segmentOrigins.map(({ originX, originY }) => `${originX},${originY}`)
  );
  const hasSegment = (originX: number, originY: number) =>
    originSet.has(`${originX},${originY}`);
  const getConnections = (originX: number, originY: number) => {
    let connections = RoadConnection.None;
    if (hasSegment(originX, originY - ROAD_SEGMENT_SIZE)) {
      connections |= RoadConnection.North;
    }
    if (hasSegment(originX, originY + ROAD_SEGMENT_SIZE)) {
      connections |= RoadConnection.South;
    }
    if (hasSegment(originX + ROAD_SEGMENT_SIZE, originY)) {
      connections |= RoadConnection.East;
    }
    if (hasSegment(originX - ROAD_SEGMENT_SIZE, originY)) {
      connections |= RoadConnection.West;
    }
    return connections;
  };

  for (const { originX, originY } of segmentOrigins) {
    const connections = getConnections(originX, originY);
    const segmentType = getSegmentType(connections);
    const pattern = generateRoadPattern(segmentType, 1);

    for (const tile of pattern) {
      const px = originX + tile.dx;
      const py = originY + tile.dy;
      if (px < 0 || py < 0 || px >= GRID_WIDTH || py >= GRID_HEIGHT) continue;
      const cell = grid[py]?.[px];
      if (!cell) continue;
      cell.type = tile.type;
      cell.originX = originX;
      cell.originY = originY;
      cell.isOrigin = tile.dx === 0 && tile.dy === 0;
    }
  }
  return grid;
};

const buildMarkersFromBoard = (
  board: BoardState
): Array<{ x: number; y: number; type: EncounterType; kind?: string }> =>
  Object.values(board.tiles).map((tile) => ({
    ...toGridCoord(tile.coord),
    type: tile.encounter ?? "empty",
    kind: tile.kind,
  }));

const directionLabel = (from: Coord, to: Coord): string => {
  if (to.x > from.x) return "East";
  if (to.x < from.x) return "West";
  if (to.y > from.y) return "South";
  return "North";
};

const directionLetter = (from: Coord, to: Coord): string => {
  if (to.x > from.x) return "E";
  if (to.x < from.x) return "W";
  if (to.y > from.y) return "S";
  return "N";
};

export default function RoguelikeBoard() {
  const phaserGameRef = useRef<PhaserGameHandle>(null);
  const hasCenteredRef = useRef(false);
  const seedRef = useRef<string>(
    `spirit-run-${Math.random().toString(36).slice(2, 8)}-${Date.now()}`
  );
  const rollRngRef = useRef(createRng(`${seedRef.current}-rolls`));
  const combatRngRef = useRef<ReturnType<typeof createRng> | null>(null);

  const [grid, setGrid] = useState<GridCell[][]>(createEmptyGrid);
  const [board, setBoard] = useState<BoardState | null>(null);
  const [currentCoord, setCurrentCoord] = useState<Coord | null>(null);
  const [markers, setMarkers] = useState<
    Array<{ x: number; y: number; type: EncounterType; kind?: string }>
  >([]);
  const [buildings, setBuildings] = useState<BuildingPlacement[]>([]);
  const [gearSlots, setGearSlots] =
    useState<Record<GearSlot, GearItem | null>>(STARTING_GEAR);
  const [selectedTactic, setSelectedTactic] =
    useState<TacticId>("balanced");
  const [combatState, setCombatState] = useState<CombatState | null>(null);
  const [turn, setTurn] = useState(1);
  const [lastRoll, setLastRoll] = useState<number | null>(null);
  const [stepsRemaining, setStepsRemaining] = useState(0);
  const [pendingChoices, setPendingChoices] = useState<Coord[] | null>(null);
  const [choiceOrigin, setChoiceOrigin] = useState<Coord | null>(null);
  const pendingLoopRewardsRef = useRef(0);
  const [loopCount, setLoopCount] = useState(0);
  const [boardLevel, setBoardLevel] = useState(1);
  const [plotProgress, setPlotProgress] = useState<Record<string, number>>({});
  const [seedCreatedAt, setSeedCreatedAt] = useState<number | null>(null);
  const [phaserReady, setPhaserReady] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [passengerGroups, setPassengerGroups] = useState<PassengerGroup[]>([]);
  const [riderCount, setRiderCount] = useState(0);
  const [diceState, setDiceState] = useState<{
    isRolling: boolean;
    dice: [number, number];
    total: number | null;
  }>({ isRolling: false, dice: [1, 1], total: null });
  const diceIntervalRef = useRef<number | null>(null);
  const diceTimeoutRef = useRef<number | null>(null);
  const [hoveredItem, setHoveredItem] = useState<InventoryTooltip | null>(null);

  const [hp, setHp] = useState(STARTING_HP);
  const [mana, setMana] = useState(STARTING_MANA);
  const [spiritEnergy, setSpiritEnergy] = useState(0);

  const [modalState, setModalState] = useState<{
    isVisible: boolean;
    title: string;
    message: string;
    completesTurn: boolean;
  }>({
    isVisible: false,
    title: "",
    message: "",
    completesTurn: false,
  });

  const inventory = useMemo(() => STARTING_INVENTORY, []);

  const gearStats = useMemo(() => {
    let attack = BASE_PLAYER_STATS.attack;
    let defense = BASE_PLAYER_STATS.defense;
    let maxHp = BASE_PLAYER_STATS.maxHp;
    let attackSpeed = BASE_PLAYER_STATS.attackSpeed;
    let critChance = BASE_PLAYER_STATS.critChance;
    let critMultiplier = BASE_PLAYER_STATS.critMultiplier;
    let lifesteal = BASE_PLAYER_STATS.lifesteal;
    let bleedChance = BASE_PLAYER_STATS.bleedChance;
    let bleedDamage = BASE_PLAYER_STATS.bleedDamage;
    let bleedDuration = BASE_PLAYER_STATS.bleedDuration;
    Object.values(gearSlots).forEach((gear) => {
      if (!gear) return;
      attack += gear.attack ?? 0;
      defense += gear.defense ?? 0;
      maxHp += gear.maxHp ?? 0;
      attackSpeed += gear.attackSpeed ?? 0;
      critChance += gear.critChance ?? 0;
      critMultiplier += gear.critMultiplier ?? 0;
      lifesteal += gear.lifesteal ?? 0;
      bleedChance += gear.bleedChance ?? 0;
      bleedDamage += gear.bleedDamage ?? 0;
      bleedDuration += gear.bleedDuration ?? 0;
    });
    return {
      attack,
      defense,
      maxHp,
      attackSpeed: Math.max(0.3, attackSpeed),
      critChance: Math.min(0.75, Math.max(0, critChance)),
      critMultiplier: Math.max(1.2, critMultiplier),
      lifesteal: Math.min(0.5, Math.max(0, lifesteal)),
      bleedChance: Math.min(0.8, Math.max(0, bleedChance)),
      bleedDamage: Math.max(0, bleedDamage),
      bleedDuration: Math.max(1, Math.round(bleedDuration)),
    };
  }, [gearSlots]);

  const formatGearStats = useCallback((gear?: GearItem | null) => {
    if (!gear) return "Empty slot.";
    const parts = [
      gear.attack ? `+${gear.attack} attack` : null,
      gear.defense ? `+${gear.defense} defense` : null,
      gear.maxHp ? `+${gear.maxHp} max HP` : null,
      gear.attackSpeed ? `+${gear.attackSpeed.toFixed(2)} speed` : null,
      gear.critChance ? `+${Math.round(gear.critChance * 100)}% crit` : null,
      gear.critMultiplier ? `+${gear.critMultiplier.toFixed(2)} critx` : null,
      gear.lifesteal ? `+${Math.round(gear.lifesteal * 100)}% lifesteal` : null,
      gear.bleedChance
        ? `+${Math.round(gear.bleedChance * 100)}% bleed`
        : null,
      gear.bleedDamage ? `+${gear.bleedDamage} bleed dmg` : null,
      gear.bleedDuration ? `+${gear.bleedDuration} bleed turns` : null,
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(" ") : "No stat bonuses.";
  }, []);

  const availableTactics = useMemo(() => {
    const unlocked = new Set<TacticId>(["balanced"]);
    Object.values(gearSlots).forEach((gear) => {
      gear?.unlocksTactics?.forEach((tactic) => unlocked.add(tactic));
    });
    return Array.from(unlocked);
  }, [gearSlots]);

  const rewardSlotGear = combatState?.reward
    ? gearSlots[combatState.reward.slot]
    : null;

  useEffect(() => {
    if (!availableTactics.includes(selectedTactic)) {
      setSelectedTactic("balanced");
    }
  }, [availableTactics, selectedTactic]);

  useEffect(() => {
    setHp((prev) => Math.min(prev, gearStats.maxHp));
  }, [gearStats.maxHp]);

  useEffect(() => {
    return () => {
      if (diceIntervalRef.current) {
        window.clearInterval(diceIntervalRef.current);
      }
      if (diceTimeoutRef.current) {
        window.clearTimeout(diceTimeoutRef.current);
      }
    };
  }, []);

  const loopIndexByKey = useMemo(() => {
    if (!board) return new Map<string, number>();
    const map = new Map<string, number>();
    board.loop.forEach((coord, index) => {
      map.set(coordKey(coord.x, coord.y), index);
    });
    return map;
  }, [board]);

  useEffect(() => {
    const seed = seedRef.current;
    hasCenteredRef.current = false;
    const seedState = loadSeedState(seed, DIFFICULTY_TIER);
    setSeedCreatedAt(seedState.createdAt);
    setPlotProgress(seedState.plotProgress ?? {});
    setLoopCount(seedState.loopCount ?? 0);
    setBoardLevel(seedState.boardLevel ?? 1);

    const boardState = generateBoard({
      seed,
      loopLength: START_LOOP_LENGTH,
      junctionCount: START_JUNCTIONS,
      minEventEvery: EVENT_MIN,
      maxEventEvery: EVENT_MAX,
      growthMinPercent: GROWTH_MIN,
      growthMaxPercent: GROWTH_MAX,
      gridWidth: SEGMENT_GRID_WIDTH,
      gridHeight: SEGMENT_GRID_HEIGHT,
    });

    const encounterRng = createRng(`${seed}-encounters`);
    Object.values(boardState.tiles).forEach((tile) => {
      if (tile.kind === "start") {
        tile.encounter = "empty";
        return;
      }
      tile.encounter = encounterRoll(encounterRng);
    });

    const baseGrid = buildGridFromBoard(boardState);
    const enclosedRegions = computeEnclosedRegions(baseGrid);
    const sortedRegions = [...enclosedRegions].sort(
      (a, b) => b.length - a.length
    );
    const mainInterior = sortedRegions[0] ?? [];
    const sideInteriors = sortedRegions.slice(1);
    const interiorKeys = new Set<string>();
    mainInterior.forEach((coord) =>
      interiorKeys.add(gridKey(coord.x, coord.y))
    );
    sideInteriors.forEach((region) =>
      region.forEach((coord) => interiorKeys.add(gridKey(coord.x, coord.y)))
    );

    const buildingRng = createRng(`${seed}-buildings`);
    const { grid: gridWithBuildings, buildings: placements } = placeBuildings(
      baseGrid,
      boardState,
      buildingRng
    );
    const gridWithBackground = fillOuterCommercial(
      gridWithBuildings,
      boardState,
      buildingRng,
      placements,
      interiorKeys
    );
    const gridWithGreenery = placeGreeneryBetweenBuildings(
      gridWithBackground,
      buildingRng,
      placements,
      interiorKeys
    );
    const gridWithSideDecor = decorateSideLoopInteriors(
      gridWithGreenery,
      buildingRng,
      sideInteriors,
      placements
    );
    const initialPassengers = placements.map((building, index) => ({
      buildingIndex: index,
      passengers: createPassengerGroup(
        building,
        `init-${index}`,
        gridWithSideDecor
      ),
    }));

    setBoard(boardState);
    setGrid(gridWithSideDecor);
    setMarkers(buildMarkersFromBoard(boardState));
    setBuildings(placements);
    setPassengerGroups(initialPassengers);
    setRiderCount(0);
    setCurrentCoord(boardState.start);
    setTurn(1);
    setLastRoll(null);
    setStepsRemaining(0);
    setPendingChoices(null);
    setCombatState(null);
    pendingLoopRewardsRef.current = 0;
  }, []);

  useEffect(() => {
    if (!currentCoord || !phaserReady) return;
    const gridCoord = toGridCoord(currentCoord);
    phaserGameRef.current?.setActiveTile(gridCoord);
    phaserGameRef.current?.setPlayerToken(gridCoord);
    if (board) {
      const tile = board.tiles[coordKey(currentCoord.x, currentCoord.y)];
      const next = tile?.next?.length === 1 ? tile.next[0] : null;
      if (next) {
        const dx = next.x - currentCoord.x;
        const dy = next.y - currentCoord.y;
        const facing =
          Math.abs(dx) >= Math.abs(dy)
            ? dx >= 0
              ? "e"
              : "w"
            : dy >= 0
              ? "s"
              : "n";
        phaserGameRef.current?.setPlayerFacing?.(facing);
      }
    }
    if (!hasCenteredRef.current) {
      phaserGameRef.current?.centerCameraOn(gridCoord);
      hasCenteredRef.current = true;
    }
  }, [currentCoord, phaserReady, board]);

  useEffect(() => {
    if (!phaserReady) return;
    if (pendingChoices && choiceOrigin) {
      const tiles = pendingChoices.map((choice) => ({
        ...toGridCoord(choice),
        label: directionLetter(choiceOrigin, choice),
      }));
      phaserGameRef.current?.setPreviewTiles(tiles);
      return;
    }
    if (!isAnimating) {
      phaserGameRef.current?.setPreviewTiles([]);
    }
  }, [pendingChoices, choiceOrigin, phaserReady, isAnimating]);

  useEffect(() => {
    if (!phaserReady) return;
    phaserGameRef.current?.setEncounterMarkers(markers);
  }, [markers, phaserReady]);

  useEffect(() => {
    if (!phaserReady) return;
    const passengers = passengerGroups.flatMap((group) => group.passengers);
    phaserGameRef.current?.setStaticCharacters(passengers);
  }, [passengerGroups, phaserReady]);

  useEffect(() => {
    if (!seedCreatedAt) return;
    saveSeedState({
      seed: seedRef.current,
      difficultyTier: DIFFICULTY_TIER,
      createdAt: seedCreatedAt,
      updatedAt: Date.now(),
      boardLevel,
      loopCount,
      plotProgress,
    });
  }, [boardLevel, loopCount, plotProgress, seedCreatedAt]);

  const applyLoopReward = useCallback((loopsCrossed: number) => {
    if (loopsCrossed <= 0) return;
    setLoopCount((prev) => prev + loopsCrossed);
    setBoardLevel((prev) => prev + loopsCrossed);
    pendingLoopRewardsRef.current += loopsCrossed;
    setHp((prev) =>
      Math.min(
        gearStats.maxHp,
        prev + Math.floor(gearStats.maxHp * LOOP_RESTORE_PERCENT)
      )
    );
    setMana((prev) =>
      Math.min(STARTING_MANA, prev + Math.floor(STARTING_MANA * LOOP_RESTORE_PERCENT))
    );
  }, [gearStats.maxHp]);

  const applyPlotProgress = useCallback((plotId: string) => {
    setPlotProgress((prev) => {
      const current = prev[plotId] ?? 0;
      if (current >= 16) return prev;
      return { ...prev, [plotId]: current + 1 };
    });
  }, []);

  const getSidewalkCandidates = useCallback(
    (building: BuildingPlacement, gridSource: GridCell[][]): Coord[] => {
      if (!building.frontTiles || building.frontTiles.length === 0) {
        return [];
      }
      if (!gridSource || gridSource.length === 0) {
        return [];
      }
      const sidewalkCandidates: Coord[] = [];
      const candidateKeys = new Set<string>();
      const addSidewalk = (x: number, y: number) => {
        const cell = gridSource[y]?.[x];
        if (!cell || cell.type !== TileType.Road) return;
        const key = gridKey(x, y);
        if (candidateKeys.has(key)) return;
        candidateKeys.add(key);
        sidewalkCandidates.push({ x, y });
      };
      building.frontTiles.forEach((front) => {
        const originX = front.x * ROAD_SEGMENT_SIZE;
        const originY = front.y * ROAD_SEGMENT_SIZE;
        if (building.orientation === Direction.Down) {
          for (let dx = 0; dx < ROAD_SEGMENT_SIZE; dx += 1) {
            addSidewalk(originX + dx, originY);
          }
        } else if (building.orientation === Direction.Up) {
          for (let dx = 0; dx < ROAD_SEGMENT_SIZE; dx += 1) {
            addSidewalk(originX + dx, originY + ROAD_SEGMENT_SIZE - 1);
          }
        } else if (building.orientation === Direction.Left) {
          for (let dy = 0; dy < ROAD_SEGMENT_SIZE; dy += 1) {
            addSidewalk(originX + ROAD_SEGMENT_SIZE - 1, originY + dy);
          }
        } else {
          for (let dy = 0; dy < ROAD_SEGMENT_SIZE; dy += 1) {
            addSidewalk(originX, originY + dy);
          }
        }
      });
      return sidewalkCandidates;
    },
    []
  );

  const getAdjacentSidewalks = useCallback(
    (gridSource: GridCell[][], center: Coord): Coord[] => {
      if (!gridSource || gridSource.length === 0) return [];
      const candidateKeys = new Set<string>();
      const candidates: Coord[] = [];
      const offsets = [
        { x: 1, y: 0 },
        { x: -1, y: 0 },
        { x: 0, y: 1 },
        { x: 0, y: -1 },
        { x: 1, y: 1 },
        { x: -1, y: -1 },
        { x: 1, y: -1 },
        { x: -1, y: 1 },
      ];
      offsets.forEach((offset) => {
        const x = center.x + offset.x;
        const y = center.y + offset.y;
        const cell = gridSource[y]?.[x];
        if (!cell || cell.type !== TileType.Road) return;
        const key = gridKey(x, y);
        if (candidateKeys.has(key)) return;
        candidateKeys.add(key);
        candidates.push({ x, y });
      });
      return candidates;
    },
    []
  );

  const createPassengerGroup = useCallback(
    (
      building: BuildingPlacement,
      seedSuffix: string,
      gridOverride?: GridCell[][]
    ): Character[] => {
      const gridSource = gridOverride ?? grid;
      const sidewalkCandidates = getSidewalkCandidates(building, gridSource);
      const rng = createRng(`${seedRef.current}-passengers-${seedSuffix}`);
      if (sidewalkCandidates.length === 0) {
        return [];
      }
      const base = rng.pick(sidewalkCandidates);
      const count = rng.int(1, 3);
      return Array.from({ length: count }, (_, index) => {
        const offset = PASSENGER_OFFSETS[index % PASSENGER_OFFSETS.length];
        const characterType =
          rng.next() < 0.5 ? CharacterType.Banana : CharacterType.Apple;
        return {
          id: `passenger-${seedSuffix}-${index}`,
          x: base.x + 0.5 + offset.x,
          y: base.y + 0.5 + offset.y,
          direction: Direction.Down,
          speed: 0,
          characterType,
          isStatic: true,
        };
      });
    },
    [grid, getSidewalkCandidates]
  );

  const createEnemy = useCallback(
    (seedSuffix: string): Combatant => {
      const rng = createRng(`${seedRef.current}-enemy-${seedSuffix}`);
      const level = Math.max(1, boardLevel);
      const baseHp = 30 + level * 6 + rng.int(0, 10);
      const baseAttack = 6 + level * 2 + rng.int(0, 3);
      const baseDefense = 2 + Math.floor(level / 2) + rng.int(0, 2);
      const attackSpeed = 0.85 + Math.min(0.6, level * 0.03) + rng.next() * 0.1;
      const names = ["Rival Cab", "Street Thugs", "Night Riders", "Roadblock"];
      return {
        name: rng.pick(names),
        hp: baseHp,
        maxHp: baseHp,
        attack: baseAttack,
        defense: baseDefense,
        attackSpeed,
        critChance: 0.05 + Math.min(0.1, level * 0.005),
        critMultiplier: 1.4,
        lifesteal: 0,
        bleedChance: 0.05 + Math.min(0.15, level * 0.01),
        bleedDamage: 2 + Math.floor(level / 3),
        bleedDuration: 2,
      };
    },
    [boardLevel]
  );

  const startCombat = useCallback(
    (coord: Coord, extraLog: string[] = []) => {
      const seedSuffix = `${turn}-${coordKey(coord.x, coord.y)}`;
      combatRngRef.current = createRng(`${seedRef.current}-combat-${seedSuffix}`);
      const enemyCount = Math.min(3, 1 + Math.floor(boardLevel / 2));
      const enemies = Array.from({ length: enemyCount }, (_, index) =>
        createEnemy(`${seedSuffix}-${index}`)
      );
      setCombatState({
        isActive: true,
        phase: "running",
        enemies,
        playerHp: hp,
        playerGauge: 0,
        enemyGauges: enemies.map(() => 0),
        playerBleed: 0,
        enemyBleeds: enemies.map(() => 0),
        bleedTimer: 0,
        round: 0,
        log: [
          `Encounter: ${enemies.map((enemy) => enemy.name).join(", ")}`,
          ...extraLog,
        ],
        victory: false,
      });
    },
    [createEnemy, hp, turn, boardLevel]
  );

  const upgradeBuildingAt = useCallback(
    (coord: Coord): string | null => {
      const key = coordKey(coord.x, coord.y);
      const targetIndex = buildings.findIndex((building) =>
        building.frontKeys.includes(key)
      );
      if (targetIndex === -1) return null;
      const target = buildings[targetIndex];
      const nextLevel = Math.min(target.level + 1, MAX_BUILDING_LEVEL);
      if (nextLevel === target.level) return null;
      const variant = pickUpgradeVariant(target, seedRef.current, nextLevel);
      const nextId = variant?.id ?? target.id;
      const nextName = variant?.name ?? target.name;

      setBuildings((prev) =>
        prev.map((building, index) =>
          index === targetIndex
            ? { ...building, id: nextId, name: nextName, level: nextLevel }
            : building
        )
      );

      setGrid((prev) => {
        const updated = cloneGrid(prev);
        const { origin, footprint } = target;
        for (let dy = 0; dy < footprint.height; dy += 1) {
          for (let dx = 0; dx < footprint.width; dx += 1) {
            const cell = updated[origin.y + dy]?.[origin.x + dx];
            if (!cell) continue;
            cell.type = TileType.Building;
            cell.buildingId = nextId;
            cell.buildingOrientation = target.orientation;
            cell.originX = origin.x;
            cell.originY = origin.y;
            cell.isOrigin = dx === 0 && dy === 0;
          }
        }
        return updated;
      });

      return `${nextName} upgraded to tier ${nextLevel}.`;
    },
    [buildings]
  );

  const handlePassengerStop = useCallback(
    (coord: Coord): PassengerStopEvent | null => {
      const transfers: PassengerTransfer[] = [];
      const key = coordKey(coord.x, coord.y);
      const targetIndex = buildings.findIndex((building) =>
        building.frontKeys.includes(key)
      );
      const gridCoord = toGridCoord(coord);
      const taxiPos = { x: gridCoord.x + 0.5, y: gridCoord.y + 0.5 };

      const addDropoffs = (
        count: number,
        sidewalkCandidates: Coord[],
        seedSuffix: string
      ) => {
        if (count <= 0) return;
        const rng = createRng(`${seedRef.current}-passenger-drop-${seedSuffix}`);
        const base =
          sidewalkCandidates.length > 0
            ? rng.pick(sidewalkCandidates)
            : { x: gridCoord.x, y: gridCoord.y };
        for (let i = 0; i < count; i += 1) {
          const offset = PASSENGER_OFFSETS[i % PASSENGER_OFFSETS.length];
          const characterType =
            rng.next() < 0.5 ? CharacterType.Banana : CharacterType.Apple;
          transfers.push({
            from: { ...taxiPos },
            to: {
              x: base.x + 0.5 + offset.x,
              y: base.y + 0.5 + offset.y,
            },
            characterType,
          });
        }
      };

      if (targetIndex === -1) {
        if (riderCount > 0) {
          const droppedOff = riderCount;
          const sidewalkCandidates = getAdjacentSidewalks(grid, gridCoord);
          addDropoffs(
            droppedOff,
            sidewalkCandidates,
            `free-${turn}-${coordKey(coord.x, coord.y)}`
          );
          setRiderCount(0);
          return { pickedUp: 0, droppedOff, transfers };
        }
        return null;
      }
      const currentGroup = passengerGroups.find(
        (group) => group.buildingIndex === targetIndex
      );
      const pickedUp = currentGroup?.passengers.length ?? 0;
      const droppedOff = riderCount;
      const sidewalkCandidates = getSidewalkCandidates(
        buildings[targetIndex],
        grid
      );
      addDropoffs(
        droppedOff,
        sidewalkCandidates,
        `stop-${turn}-${targetIndex}`
      );
      if (currentGroup?.passengers) {
        currentGroup.passengers.forEach((passenger) => {
          transfers.push({
            from: { x: passenger.x, y: passenger.y },
            to: { ...taxiPos },
            characterType: passenger.characterType,
          });
        });
      }
      const refreshed = createPassengerGroup(
        buildings[targetIndex],
        `stop-${turn}-${targetIndex}`
      );
      setPassengerGroups((prev) =>
        prev.map((group) =>
          group.buildingIndex === targetIndex
            ? { ...group, passengers: refreshed }
            : group
        )
      );
      setRiderCount(pickedUp);
      return { pickedUp, droppedOff, transfers };
    },
    [
      buildings,
      passengerGroups,
      riderCount,
      createPassengerGroup,
      turn,
      grid,
      getSidewalkCandidates,
      getAdjacentSidewalks,
    ]
  );

  useEffect(() => {
    if (!combatState || combatState.phase !== "running") return;
    const tickMs = 100;
    const interval = window.setInterval(() => {
      setCombatState((prev) => {
        if (!prev || prev.phase !== "running") return prev;
        const rng = combatRngRef.current;
        const tactic = TACTICS[selectedTactic];
        const playerAttack = Math.max(
          1,
          Math.round(gearStats.attack * tactic.attack)
        );
        const playerDefense = Math.max(
          0,
          Math.round(gearStats.defense * tactic.defense)
        );
        const playerSpeed = gearStats.attackSpeed * tactic.speed;
        const playerCritChance = Math.min(
          0.9,
          gearStats.critChance * tactic.crit
        );
        const playerCritMultiplier = gearStats.critMultiplier;

        const delta = tickMs / 1000;
        let playerGauge = prev.playerGauge + delta * playerSpeed;
        let nextPlayerHp = prev.playerHp;
        let playerBleed = prev.playerBleed;
        let bleedTimer = prev.bleedTimer + delta;
        let round = prev.round;
        const logEntries: string[] = [];
        const enemies = prev.enemies.map((enemy) => ({ ...enemy }));
        let enemyGauges = enemies.map((enemy, index) => {
          const gauge = prev.enemyGauges[index] ?? 0;
          if (enemy.hp <= 0) return 0;
          return gauge + delta * enemy.attackSpeed;
        });
        let enemyBleeds = enemies.map(
          (_enemy, index) => prev.enemyBleeds[index] ?? 0
        );

        const firstAliveIndex = () =>
          enemies.findIndex((enemy) => enemy.hp > 0);

        const resolvePlayerHit = (targetIndex: number) => {
          const enemy = enemies[targetIndex];
          if (!enemy || enemy.hp <= 0) return;
          const crit = rng
            ? rng.next() < playerCritChance
            : Math.random() < playerCritChance;
          const baseDamage = Math.max(1, playerAttack - enemy.defense);
          const damage = crit
            ? Math.max(1, Math.round(baseDamage * playerCritMultiplier))
            : baseDamage;
          enemy.hp = Math.max(0, enemy.hp - damage);
          const leech = Math.round(damage * gearStats.lifesteal);
          if (leech > 0) {
            nextPlayerHp = Math.min(gearStats.maxHp, nextPlayerHp + leech);
          }
          const bleedRoll = rng ? rng.next() : Math.random();
          if (bleedRoll < gearStats.bleedChance) {
            enemyBleeds[targetIndex] = Math.max(
              enemyBleeds[targetIndex] ?? 0,
              gearStats.bleedDuration
            );
          }
          logEntries.push(
            `Taxi hit ${enemy.name} for ${damage}${crit ? " (crit)" : ""}.`
          );
        };

        const resolveEnemyHit = (enemyIndex: number) => {
          const enemy = enemies[enemyIndex];
          if (!enemy || enemy.hp <= 0) return;
          const critChance = Math.min(0.9, enemy.critChance);
          const crit = rng
            ? rng.next() < critChance
            : Math.random() < critChance;
          const baseDamage = Math.max(1, enemy.attack - playerDefense);
          const damage = crit
            ? Math.max(1, Math.round(baseDamage * enemy.critMultiplier))
            : baseDamage;
          nextPlayerHp = Math.max(0, nextPlayerHp - damage);
          const leech = Math.round(damage * enemy.lifesteal);
          if (leech > 0) {
            enemy.hp = Math.min(enemy.maxHp, enemy.hp + leech);
          }
          const bleedRoll = rng ? rng.next() : Math.random();
          if (bleedRoll < enemy.bleedChance) {
            playerBleed = Math.max(playerBleed, enemy.bleedDuration);
          }
          logEntries.push(
            `${enemy.name} hit for ${damage}${crit ? " (crit)" : ""}.`
          );
        };

        while (playerGauge >= 1 && nextPlayerHp > 0) {
          const targetIndex = firstAliveIndex();
          if (targetIndex === -1) break;
          playerGauge -= 1;
          round += 1;
          resolvePlayerHit(targetIndex);
        }

        for (let i = 0; i < enemies.length; i += 1) {
          while (enemyGauges[i] >= 1 && enemies[i].hp > 0 && nextPlayerHp > 0) {
            enemyGauges[i] -= 1;
            round += 1;
            resolveEnemyHit(i);
          }
        }

        if (bleedTimer >= 1) {
          bleedTimer -= 1;
          for (let i = 0; i < enemies.length; i += 1) {
            const bleedTicks = enemyBleeds[i] ?? 0;
            if (bleedTicks > 0 && enemies[i].hp > 0) {
              enemyBleeds[i] = bleedTicks - 1;
              enemies[i].hp = Math.max(
                0,
                enemies[i].hp - gearStats.bleedDamage
              );
              logEntries.push(
                `${enemies[i].name} bleeds for ${gearStats.bleedDamage}.`
              );
            }
          }
          if (playerBleed > 0) {
            playerBleed -= 1;
            const maxBleedDamage = Math.max(
              0,
              ...enemies.map((enemy) => enemy.bleedDamage)
            );
            if (maxBleedDamage > 0) {
              nextPlayerHp = Math.max(0, nextPlayerHp - maxBleedDamage);
              logEntries.push(`Taxi bleeds for ${maxBleedDamage}.`);
            }
          }
        }

        enemyGauges = enemyGauges.map((gauge, index) =>
          enemies[index].hp <= 0 ? 0 : gauge
        );

        if (nextPlayerHp !== prev.playerHp) {
          setHp(nextPlayerHp);
        }

        const nextLog = [...prev.log, ...logEntries].slice(-8);
        let nextState: CombatState = {
          ...prev,
          enemies,
          playerHp: nextPlayerHp,
          playerGauge,
          enemyGauges,
          playerBleed,
          enemyBleeds,
          bleedTimer,
          round,
          log: nextLog,
        };

        const allEnemiesDown = enemies.every((enemy) => enemy.hp <= 0);
        if (allEnemiesDown || nextPlayerHp <= 0) {
          if (allEnemiesDown) {
            const reward =
              combatRngRef.current?.pick(GEAR_REWARDS) ?? GEAR_REWARDS[0];      
            nextState = {
              ...nextState,
              phase: "reward",
              reward,
              victory: true,
            };
          } else {
            nextState = {
              ...nextState,
              phase: "done",
              victory: false,
            };
          }
        }
        return nextState;
      });
    }, tickMs);

    return () => {
      window.clearInterval(interval);
    };
  }, [combatState, gearStats, selectedTactic]);

  const showModal = useCallback(
    (title: string, message: string, completesTurn: boolean) => {
      setModalState({
        isVisible: true,
        title,
        message,
        completesTurn,
      });
    },
    []
  );

  const finishTurn = useCallback(() => {
    setTurn((prev) => prev + 1);
    setStepsRemaining(0);
    setLastRoll(null);
    setPendingChoices(null);
    setChoiceOrigin(null);
    pendingLoopRewardsRef.current = 0;
  }, []);

  const resolveEncounter = useCallback(
    (coord: Coord) => {
      if (!board) return;
      const tile = board.tiles[coordKey(coord.x, coord.y)];
      if (!tile) return;

      const messages: string[] = [];
      const upgradeMessage = upgradeBuildingAt(coord);
      if (upgradeMessage) {
        messages.push(upgradeMessage);
      }
      const passengerEvent = handlePassengerStop(coord);
      if (passengerEvent) {
        if (passengerEvent.transfers.length > 0) {
          phaserGameRef.current?.animatePassengerTransfers(
            passengerEvent.transfers
          );
        }
        if (passengerEvent.droppedOff > 0) {
          messages.push(
            `Dropped off ${passengerEvent.droppedOff} passenger${
              passengerEvent.droppedOff === 1 ? "" : "s"
            }.`
          );
        }
        if (passengerEvent.pickedUp > 0) {
          messages.push(
            `Picked up ${passengerEvent.pickedUp} passenger${
              passengerEvent.pickedUp === 1 ? "" : "s"
            }.`
          );
        }
      }
      if (pendingLoopRewardsRef.current > 0) {
        messages.push(
          `Loop complete! Restored ${Math.round(
            LOOP_RESTORE_PERCENT * 100
          )}% HP + fuel.`
        );
      }
      if (turn % board.eventEvery === 0) {
        messages.push("Dispatch update: the city shifts on this route.");
      }

      applyPlotProgress(tile.plotId);

      if (tile.encounter === "battle") {
        startCombat(coord, messages);
        return;
      }

      const encounterLabel = tile.encounter ?? "event";
      const encounterMessage =
        encounterLabel === "shop"
          ? "Garage stop: tune up the cab (placeholder)."
          : encounterLabel === "minigame"
            ? "Side hustle: quick challenge (placeholder)."
            : encounterLabel === "event"
              ? "Street event: something unexpected happens (placeholder)."
              : encounterLabel === "empty"
                ? "Quiet block. You catch your breath."
                : "Route event resolved.";

      const message = [encounterMessage, ...messages].filter(Boolean).join("\n\n");
      showModal("Encounter", message, true);
    },
    [
      board,
      turn,
      applyPlotProgress,
      upgradeBuildingAt,
      handlePassengerStop,
      startCombat,
      showModal,
    ]
  );

  const planMovement = useCallback(
    (startCoord: Coord, steps: number) => {
      if (!board) {
        return {
          path: [startCoord],
          stopCoord: startCoord,
          remainingSteps: steps,
          needsChoice: false,
          loopsCrossed: 0,
        };
      }

      let remaining = steps;
      let current = startCoord;
      let loopsCrossed = 0;
      const path: Coord[] = [current];

      while (remaining > 0) {
        const tile = board.tiles[coordKey(current.x, current.y)];
        if (!tile) break;

        if (tile.next.length > 1) {
          return {
            path,
            stopCoord: current,
            remainingSteps: remaining,
            needsChoice: true,
            loopsCrossed,
          };
        }

        const next = tile.next[0];
        current = { x: next.x, y: next.y };
        path.push(current);
        remaining -= 1;

        if (
          current.x === board.start.x &&
          current.y === board.start.y
        ) {
          loopsCrossed += 1;
        }

        if (remaining > 0) {
          const nextTile = board.tiles[coordKey(current.x, current.y)];
          if (nextTile && nextTile.next.length > 1) {
            return {
              path,
              stopCoord: current,
              remainingSteps: remaining,
              needsChoice: true,
              loopsCrossed,
            };
          }
        }
      }

      return {
        path,
        stopCoord: current,
        remainingSteps: 0,
        needsChoice: false,
        loopsCrossed,
      };
    },
    [board]
  );

  const runMovement = useCallback(
    (
      path: Coord[],
      stopCoord: Coord,
      remainingSteps: number,
      needsChoice: boolean,
      loopsCrossed: number
    ) => {
      if (!phaserGameRef.current || path.length < 2) {
        setCurrentCoord(stopCoord);
        applyLoopReward(loopsCrossed);
        if (needsChoice && board) {
          const stopTile = board.tiles[coordKey(stopCoord.x, stopCoord.y)];
          setPendingChoices(stopTile?.next ?? null);
          setChoiceOrigin(stopCoord);
          setStepsRemaining(remainingSteps);
          return;
        }
        setStepsRemaining(0);
        resolveEncounter(stopCoord);
        return;
      }

      setIsAnimating(true);
      const gridPath = path.map((step) => toGridCoord(step));
      if (gridPath.length > 1) {
        phaserGameRef.current?.setPreviewTiles([gridPath[1]]);
      }
      phaserGameRef.current.animatePlayerToken(gridPath, {
        stepDuration: 220,
        onStep: (coord) => {
          phaserGameRef.current?.setPreviewTiles([{ ...coord }]);
        },
        onComplete: () => {
          phaserGameRef.current?.setPreviewTiles([]);
          setIsAnimating(false);
          setCurrentCoord(stopCoord);
          applyLoopReward(loopsCrossed);
          if (needsChoice && board) {
            const stopTile = board.tiles[coordKey(stopCoord.x, stopCoord.y)];
            setPendingChoices(stopTile?.next ?? null);
            setChoiceOrigin(stopCoord);
            setStepsRemaining(remainingSteps);
            return;
          }
          setStepsRemaining(0);
          resolveEncounter(stopCoord);
        },
      });
    },
    [applyLoopReward, board, resolveEncounter]
  );

  const moveSteps = useCallback(
    (startCoord: Coord, steps: number) => {
      const plan = planMovement(startCoord, steps);
      runMovement(
        plan.path,
        plan.stopCoord,
        plan.remainingSteps,
        plan.needsChoice,
        plan.loopsCrossed
      );
    },
    [planMovement, runMovement]
  );

  const rollDice = useCallback(() => {
    if (!board || !currentCoord) return;
    if (
      stepsRemaining > 0 ||
      pendingChoices ||
      modalState.isVisible ||
      isAnimating ||
      combatState?.isActive ||
      diceState.isRolling
    ) {
      return;
    }
    const dieOne = rollRngRef.current.int(1, 6);
    const dieTwo = rollRngRef.current.int(1, 6);
    const total = dieOne + dieTwo;

    if (diceIntervalRef.current) {
      window.clearInterval(diceIntervalRef.current);
    }
    if (diceTimeoutRef.current) {
      window.clearTimeout(diceTimeoutRef.current);
    }

    setLastRoll(null);
    setDiceState({ isRolling: true, dice: [1, 1], total: null });
    diceIntervalRef.current = window.setInterval(() => {
      setDiceState((prev) => ({
        ...prev,
        dice: [
          Math.floor(Math.random() * 6) + 1,
          Math.floor(Math.random() * 6) + 1,
        ],
      }));
    }, 80);
    diceTimeoutRef.current = window.setTimeout(() => {
      if (diceIntervalRef.current) {
        window.clearInterval(diceIntervalRef.current);
      }
      setDiceState({ isRolling: false, dice: [dieOne, dieTwo], total });
      setLastRoll(total);
      setStepsRemaining(total);
      moveSteps(currentCoord, total);
    }, 900);
  }, [
    board,
    currentCoord,
    stepsRemaining,
    pendingChoices,
    modalState.isVisible,
    isAnimating,
    combatState,
    diceState.isRolling,
    moveSteps,
  ]);

  const handleChoice = useCallback(
    (choice: Coord) => {
      if (!board || !currentCoord || stepsRemaining <= 0) return;
      const remainingAfter = stepsRemaining - 1;
      const initialLoopsCrossed =
        choice.x === board.start.x && choice.y === board.start.y ? 1 : 0;

      const plan = planMovement(choice, remainingAfter);
      const fullPath = [currentCoord, ...plan.path];

      setPendingChoices(null);
      setChoiceOrigin(null);

      runMovement(
        fullPath,
        plan.stopCoord,
        plan.remainingSteps,
        plan.needsChoice,
        plan.loopsCrossed + initialLoopsCrossed
      );
    },
    [board, currentCoord, stepsRemaining, planMovement, runMovement]
  );

  const handleModalClose = useCallback(() => {
    const completesTurn = modalState.completesTurn;
    setModalState((prev) => ({ ...prev, isVisible: false }));
    if (completesTurn) {
      finishTurn();
    }
  }, [modalState.completesTurn, finishTurn]);

  const currentKey = currentCoord
    ? coordKey(currentCoord.x, currentCoord.y)
    : null;
  const currentIndex = currentKey ? loopIndexByKey.get(currentKey) : null;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100vh",
        width: "100vw",
        overflow: "hidden",
        position: "relative",
        background: "#4a5d6a",
      }}
    >
      <div
        className="rct-frame"
        style={{
          position: "absolute",
          top: 8,
          left: 8,
          zIndex: 1000,
          padding: 10,
          minWidth: 240,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          color: "var(--rct-text-light)",
        }}
      >
        <div style={{ fontSize: 16, fontWeight: "bold" }}>Taxi Route</div>
        <div style={{ fontSize: 14 }}>Turn: {turn}</div>
        <div style={{ fontSize: 14 }}>Route Tier: {boardLevel}</div>
        <div style={{ fontSize: 14 }}>Loops: {loopCount}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14 }}>
          <img src="/roguelike/icon_hp.png" alt="HP" width={16} height={16} />
          HP: {hp}/{gearStats.maxHp}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14 }}>
          <img src="/roguelike/icon_fuel.png" alt="Fuel" width={16} height={16} />
          Fuel: {mana}/{STARTING_MANA}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14 }}>
          <img src="/roguelike/icon_tips.png" alt="Tips" width={16} height={16} />
          Tips: {spiritEnergy}
        </div>       
        <div style={{ fontSize: 14 }}>
          Stop: {currentIndex !== null ? currentIndex + 1 : "-"}
        </div>
        <div style={{ fontSize: 14 }}>
          Steps Remaining: {stepsRemaining}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            className="rct-button"
            onClick={() => {
              rollDice();
              playDoubleClickSound();
            }}
            disabled={
              stepsRemaining > 0 ||
              !!pendingChoices ||
              modalState.isVisible ||
              isAnimating ||
              combatState?.isActive ||
              diceState.isRolling
            }
            style={{
              padding: "6px 12px",
              fontSize: 14,
              opacity:
                stepsRemaining > 0 ||
                pendingChoices ||
                modalState.isVisible ||
                isAnimating ||
                combatState?.isActive ||
                diceState.isRolling
                  ? 0.6
                  : 1,
            }}
          >
            Roll 2d6
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {[diceState.dice[0], diceState.dice[1]].map((die, index) => (
              <div
                key={`die-${index}`}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 6,
                  background: "rgba(15, 18, 22, 0.7)",
                  border: "1px solid rgba(255, 255, 255, 0.15)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 14,
                  fontWeight: 700,
                }}
              >
                {die}
              </div>
            ))}
            <div style={{ fontSize: 14, minWidth: 70 }}>
              {diceState.isRolling
                ? "Rolling..."
                : lastRoll !== null
                  ? `Total ${lastRoll}`
                  : "Ready"}
            </div>
          </div>
        </div>
      </div>

      <div
        className="rct-frame"
        style={{
          position: "absolute",
          bottom: 8,
          left: 8,
          zIndex: 1000,
          padding: 10,
          minWidth: 240,
          maxWidth: 300,
          maxHeight: "45vh",
          overflow: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 10,
          color: "var(--rct-text-light)",
        }}
      >
        <div style={{ fontWeight: "bold" }}>Inventory</div>
        {hoveredItem && (
          <div
            style={{
              position: "absolute",
              right: 10,
              top: 34,
              width: 190,
              background: "rgba(12, 14, 18, 0.95)",
              border: "1px solid rgba(255,255,255,0.12)",
              padding: 8,
              zIndex: 5,
              pointerEvents: "none",
            }}
          >
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {hoveredItem.icon ? (
                <img
                  src={hoveredItem.icon}
                  alt={hoveredItem.name}
                  width={36}
                  height={36}
                  style={{ imageRendering: "pixelated" }}
                />
              ) : (
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 6,
                    background: "rgba(255,255,255,0.08)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 700,
                    fontSize: 12,
                  }}
                >
                  {hoveredItem.name.slice(0, 1)}
                </div>
              )}
              <div style={{ fontSize: 12, fontWeight: 600 }}>
                {hoveredItem.name}
              </div>
            </div>
            {hoveredItem.extra && (
              <div style={{ fontSize: 11, opacity: 0.7, marginTop: 4 }}>
                {hoveredItem.extra}
              </div>
            )}
            {hoveredItem.detail && (
              <div style={{ fontSize: 11, opacity: 0.8, marginTop: 6 }}>
                {hoveredItem.detail}
              </div>
            )}
          </div>
        )}

        <div style={{ fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase", opacity: 0.7 }}>
          Cab Upgrades
        </div>
        {inventory.upgrades.length === 0 ? (
          <div style={{ fontSize: 12, opacity: 0.7 }}>No upgrades yet.</div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
            {inventory.upgrades.map((item) => (
              <div
                key={`upgrade-${item.name}`}
                style={{
                  position: "relative",
                  width: "100%",
                  aspectRatio: "1 / 1",
                  background: "rgba(15, 18, 22, 0.6)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 6,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
                onMouseEnter={() =>
                  setHoveredItem({
                    name: item.name,
                    detail: item.detail,
                    icon: item.icon,
                    extra: item.tier ? `Tier ${item.tier}` : undefined,
                  })
                }
                onMouseLeave={() => setHoveredItem(null)}
              >
                {item.icon && (
                  <img
                    src={item.icon}
                    alt={item.name}
                    width={28}
                    height={28}
                    style={{ imageRendering: "pixelated" }}
                  />
                )}
                {item.tier && (
                  <div
                    style={{
                      position: "absolute",
                      top: 2,
                      right: 4,
                      fontSize: 9,
                      opacity: 0.75,
                    }}
                  >
                    T{item.tier}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div style={{ fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase", opacity: 0.7 }}>
          Trunk
        </div>
        {inventory.trunk.length === 0 ? (
          <div style={{ fontSize: 12, opacity: 0.7 }}>Empty trunk.</div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
            {inventory.trunk.map((item) => (
              <div
                key={`trunk-${item.name}`}
                style={{
                  position: "relative",
                  width: "100%",
                  aspectRatio: "1 / 1",
                  background: "rgba(15, 18, 22, 0.6)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 6,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
                onMouseEnter={() =>
                  setHoveredItem({
                    name: item.name,
                    detail: item.detail,
                    icon: item.icon,
                    extra: item.count ? `x${item.count}` : undefined,
                  })
                }
                onMouseLeave={() => setHoveredItem(null)}
              >
                {item.icon && (
                  <img
                    src={item.icon}
                    alt={item.name}
                    width={28}
                    height={28}
                    style={{ imageRendering: "pixelated" }}
                  />
                )}
                {item.count && (
                  <div
                    style={{
                      position: "absolute",
                      top: 2,
                      right: 4,
                      fontSize: 9,
                      opacity: 0.75,
                    }}
                  >
                    x{item.count}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div style={{ fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase", opacity: 0.7 }}>
          Relics
        </div>
        {inventory.relics.length === 0 ? (
          <div style={{ fontSize: 12, opacity: 0.7 }}>No relics found.</div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
            {inventory.relics.map((item) => (
              <div
                key={`relic-${item.name}`}
                style={{
                  position: "relative",
                  width: "100%",
                  aspectRatio: "1 / 1",
                  background: "rgba(15, 18, 22, 0.6)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 6,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
                onMouseEnter={() =>
                  setHoveredItem({
                    name: item.name,
                    detail: item.detail,
                    icon: item.icon,
                  })
                }
                onMouseLeave={() => setHoveredItem(null)}
              >
                {item.icon && (
                  <img
                    src={item.icon}
                    alt={item.name}
                    width={28}
                    height={28}
                    style={{ imageRendering: "pixelated" }}
                  />
                )}
              </div>
            ))}
          </div>
        )}

        <div style={{ fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase", opacity: 0.7 }}>
          Gear Slots
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
          {(["engine", "armor", "gadget"] as GearSlot[]).map((slot) => {
            const gear = gearSlots[slot];
            const detailParts = [
              gear?.attack ? `+${gear.attack} atk` : null,
              gear?.defense ? `+${gear.defense} def` : null,
              gear?.maxHp ? `+${gear.maxHp} hp` : null,
              gear?.attackSpeed ? `+${gear.attackSpeed.toFixed(2)} spd` : null,
              gear?.critChance ? `+${Math.round(gear.critChance * 100)}% crit` : null,
              gear?.critMultiplier ? `+${gear.critMultiplier.toFixed(2)} critx` : null,
              gear?.lifesteal ? `+${Math.round(gear.lifesteal * 100)}% ls` : null,
              gear?.bleedChance ? `+${Math.round(gear.bleedChance * 100)}% bleed` : null,
              gear?.bleedDamage ? `+${gear.bleedDamage} bleed` : null,
            ].filter(Boolean);
            return (
              <div
                key={`gear-${slot}`}
                style={{
                  position: "relative",
                  width: "100%",
                  aspectRatio: "1 / 1",
                  background: "rgba(15, 18, 22, 0.6)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 6,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 11,
                  fontWeight: 700,
                  color: gear ? "var(--rct-text-light)" : "rgba(255,255,255,0.5)",
                }}
                onMouseEnter={() =>
                  setHoveredItem(
                    gear
                      ? {
                          name: gear.name,
                          detail: detailParts.join(" "),
                          extra: slot.toUpperCase(),
                        }
                      : {
                          name: `${slot.toUpperCase()} Slot`,
                          detail: "Empty",
                          extra: "No gear equipped",
                        }
                  )
                }
                onMouseLeave={() => setHoveredItem(null)}
              >
                {slot.toUpperCase()}
              </div>
            );
          })}
        </div>
      </div>

      {pendingChoices && choiceOrigin && (
        <div
          className="rct-frame"
          style={{
            position: "absolute",
            top: 8,
            right: 8,
            zIndex: 1000,
            padding: 10,
            minWidth: 200,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            color: "var(--rct-text-light)",
          }}
        >
          <div style={{ fontWeight: "bold" }}>Junction Choice</div>
          {pendingChoices.map((choice) => (
            <button
              key={coordKey(choice.x, choice.y)}
              className="rct-button"
              onClick={() => {
                handleChoice(choice);
                playDoubleClickSound();
              }}
              style={{ padding: "6px 12px", fontSize: 14 }}
            >
              {directionLabel(choiceOrigin, choice)}
            </button>
          ))}
        </div>
      )}

      {combatState?.isActive && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "rgba(20, 26, 32, 0.7)",
            zIndex: 1200,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
          }}
        >
          <div
            className="rct-frame"
            style={{
              width: "100%",
              maxWidth: 900,
              minHeight: 320,
              padding: 20,
              display: "flex",
              flexDirection: "column",
              gap: 16,
              color: "var(--rct-text-light)",
              background: "rgba(30, 37, 44, 0.95)",
            }}
          >
            <div style={{ fontWeight: "bold", fontSize: 18 }}>
              Combat Encounter
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 16,
                alignItems: "center",
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  padding: 12,
                  background: "rgba(15, 18, 22, 0.5)",
                }}
              >
                <div style={{ fontWeight: 600 }}>Taxi Crew</div>
                <img
                  src="/cars/taxis.png"
                  alt="Player taxi"
                  width={96}
                  height={48}
                  style={{ imageRendering: "pixelated" }}
                />
                <div style={{ fontSize: 13 }}>
                  HP: {combatState.playerHp}/{gearStats.maxHp}
                </div>
                <div style={{ fontSize: 12, opacity: 0.8 }}>
                  ATK {gearStats.attack} | DEF {gearStats.defense} | SPD{" "}
                  {gearStats.attackSpeed.toFixed(2)}
                </div>
                <div style={{ fontSize: 12, opacity: 0.8 }}>
                  CRIT {(gearStats.critChance * 100).toFixed(0)}% x
                  {gearStats.critMultiplier.toFixed(2)} | LS{" "}
                  {(gearStats.lifesteal * 100).toFixed(0)}%
                </div>
                <div style={{ fontSize: 12, opacity: 0.8 }}>
                  BLEED {(gearStats.bleedChance * 100).toFixed(0)}% for{" "}
                  {gearStats.bleedDamage} ({gearStats.bleedDuration})
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      background: `conic-gradient(#ffd54f ${Math.min(
                        360,
                        combatState.playerGauge * 360
                      )}deg, rgba(255, 213, 79, 0.15) 0deg)`,
                      border: "2px solid rgba(255, 213, 79, 0.35)",
                    }}
                  />
                  <div style={{ fontSize: 12, opacity: 0.7 }}>
                    Next move incoming
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {Object.entries(TACTICS).map(([id, tactic]) => {
                    const tacticId = id as TacticId;
                    const available = availableTactics.includes(tacticId);
                    return (
                      <button
                        key={id}
                        className="rct-button"
                        onClick={() => {
                          if (available) {
                            setSelectedTactic(tacticId);
                            playDoubleClickSound();
                          }
                        }}
                        style={{
                          padding: "4px 10px",
                          fontSize: 12,
                          opacity: available ? 1 : 0.4,
                          border:
                            selectedTactic === tacticId
                              ? "1px solid #ffd54f"
                              : "1px solid transparent",
                        }}
                      >
                        {tactic.label}
                      </button>
                    );
                  })}
                </div>
                <div style={{ fontSize: 12, opacity: 0.7 }}>
                  {TACTICS[selectedTactic].description}
                </div>
              </div>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  padding: 12,
                  background: "rgba(15, 18, 22, 0.5)",
                  textAlign: "right",
                }}
              >
                <div style={{ fontWeight: 600 }}>Opposition</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {combatState.enemies.map((enemy, index) => {
                    const gauge = combatState.enemyGauges[index] ?? 0;
                    const isDown = enemy.hp <= 0;
                    return (
                      <div
                        key={`enemy-${index}`}
                        style={{
                          padding: 8,
                          background: "rgba(10, 12, 16, 0.6)",
                          opacity: isDown ? 0.5 : 1,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 8,
                          }}
                        >
                          <div style={{ fontWeight: 600 }}>{enemy.name}</div>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            <div
                              style={{
                                width: 22,
                                height: 22,
                                borderRadius: "50%",
                                background: `conic-gradient(#ff8a65 ${Math.min(
                                  360,
                                  gauge * 360
                                )}deg, rgba(255, 138, 101, 0.15) 0deg)`,
                                border: "2px solid rgba(255, 138, 101, 0.35)",
                              }}
                            />
                            <div style={{ fontSize: 11, opacity: 0.7 }}>
                              Next
                            </div>
                          </div>
                        </div>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "flex-end",
                            marginTop: 4,
                          }}
                        >
                          <img
                            src="/cars/jeeps.png"
                            alt="Enemy vehicle"
                            width={88}
                            height={44}
                            style={{ imageRendering: "pixelated" }}
                          />
                        </div>
                        <div style={{ fontSize: 12 }}>
                          HP: {enemy.hp}/{enemy.maxHp}
                        </div>
                        <div style={{ fontSize: 12, opacity: 0.8 }}>
                          ATK {enemy.attack} | DEF {enemy.defense} | SPD{" "}
                          {enemy.attackSpeed.toFixed(2)}
                        </div>
                        <div style={{ fontSize: 12, opacity: 0.8 }}>
                          CRIT {(enemy.critChance * 100).toFixed(0)}% x
                          {enemy.critMultiplier.toFixed(2)} | LS{" "}
                          {(enemy.lifesteal * 100).toFixed(0)}%
                        </div>
                        <div style={{ fontSize: 12, opacity: 0.8 }}>
                          BLEED {(enemy.bleedChance * 100).toFixed(0)}% for{" "}
                          {enemy.bleedDamage} ({enemy.bleedDuration})
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            <div
              style={{
                display: "flex",
                gap: 16,
                flexWrap: "wrap",
                alignItems: "flex-start",
              }}
            >
              <div style={{ flex: 1, minWidth: 260 }}>
                <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 6 }}>
                  Combat Log
                </div>
                <div
                  style={{
                    background: "rgba(15, 18, 22, 0.6)",
                    padding: 10,
                    minHeight: 90,
                    fontSize: 12,
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  {combatState.log.map((line, idx) => (
                    <div key={`combat-log-${idx}`}>{line}</div>
                  ))}
                </div>
              </div>
              <div style={{ flex: 1, minWidth: 260 }}>
                {combatState.phase === "reward" && combatState.reward && (
                  <div
                    style={{
                      background: "rgba(15, 18, 22, 0.6)",
                      padding: 12,
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <div style={{ fontWeight: 600 }}>Reward</div>
                    <div style={{ fontSize: 11, opacity: 0.6 }}>
                      Current {combatState.reward.slot}
                    </div>
                    <div style={{ fontSize: 12 }}>
                      {rewardSlotGear ? rewardSlotGear.name : "Empty slot"}
                    </div>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>
                      {formatGearStats(rewardSlotGear)}
                    </div>
                    <div style={{ fontSize: 11, opacity: 0.6, marginTop: 6 }}>
                      New gear
                    </div>
                    <div style={{ fontSize: 13 }}>
                      {combatState.reward.name} ({combatState.reward.slot})
                    </div>
                    <div style={{ fontSize: 12, opacity: 0.75 }}>
                      {formatGearStats(combatState.reward)}
                    </div>
                    {combatState.reward.unlocksTactics && combatState.reward.unlocksTactics.length > 0 && (
                      <div style={{ fontSize: 12, opacity: 0.7 }}>
                        Unlocks tactics: {combatState.reward.unlocksTactics.map((tactic) => TACTICS[tactic].label).join(", ")}
                      </div>
                    )}
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        className="rct-button"
                        onClick={() => {
                          setGearSlots((prev) => ({
                            ...prev,
                            [combatState.reward!.slot]: combatState.reward!,
                          }));
                          setCombatState((prev) =>
                            prev
                              ? { ...prev, phase: "done", victory: true }
                              : prev
                          );
                          playDoubleClickSound();
                        }}
                        style={{ padding: "6px 12px", fontSize: 12 }}
                      >
                        Replace {combatState.reward.slot}
                      </button>
                      <button
                        className="rct-button"
                        onClick={() => {
                          setSpiritEnergy((prev) => prev + 10);
                          setCombatState((prev) =>
                            prev
                              ? { ...prev, phase: "done", victory: true }
                              : prev
                          );
                          playDoubleClickSound();
                        }}
                        style={{ padding: "6px 12px", fontSize: 12 }}
                      >
                        Discard for +10 tips
                      </button>
                    </div>
                  </div>
                )}
                {combatState.phase === "done" && (
                  <div
                    style={{
                      background: "rgba(15, 18, 22, 0.6)",
                      padding: 12,
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <div style={{ fontWeight: 600 }}>
                      {combatState.victory ? "Victory!" : "Defeat"}
                    </div>
                    <button
                      className="rct-button"
                      onClick={() => {
                        setCombatState(null);
                        finishTurn();
                        playDoubleClickSound();
                      }}
                      style={{ padding: "6px 12px", fontSize: 12 }}
                    >
                      Continue
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <div
        style={{
          flex: 1,
          position: "relative",
          overflow: "hidden",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            position: "relative",
            overflow: "auto",
            maxWidth: "100%",
            maxHeight: "100%",
            width: "100%",
            height: "100%",
          }}
        >
          <PhaserGame
            ref={phaserGameRef}
            grid={grid}
            selectedTool={ToolType.None}
            selectedBuildingId={null}
            buildingOrientation={Direction.Down}
            zoom={1}
            onTileClick={() => {}}
            onTilesDrag={() => {}}
            onEraserDrag={() => {}}
            onRoadDrag={() => {}}
            onZoomChange={() => {}}
            onReady={() => setPhaserReady(true)}
            showPaths={false}
            showStats={false}
          />
        </div>
      </div>

      <Modal
        isVisible={modalState.isVisible}
        title={modalState.title}
        message={modalState.message}
        onClose={handleModalClose}
      />
    </div>
  );
}
