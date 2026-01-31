export type EncounterType =
  | "battle"
  | "shop"
  | "event"
  | "minigame"
  | "boss"
  | "empty";

export type TileKind = "road" | "junction" | "start";

export type Direction = "north" | "south" | "east" | "west";

export type ItemRarity = "common" | "uncommon" | "rare" | "legendary";

export type EquipmentSlot =
  | "weapon"
  | "armor"
  | "ring"
  | "amulet"
  | "trinket";

export interface Coord {
  x: number;
  y: number;
}

export interface BoardTile {
  id: string;
  coord: Coord;
  kind: TileKind;
  encounter?: EncounterType;
  next: Coord[];
  plotId: string;
}

export interface BranchDef {
  entryIndex: number;
  exitIndex: number;
  path: Coord[];
}

export interface BoardGenParams {
  seed: string;
  loopLength: number;
  junctionCount: number;
  minEventEvery: number;
  maxEventEvery: number;
  gridWidth?: number;
  gridHeight?: number;
  growthMinPercent?: number;
  growthMaxPercent?: number;
}

export interface BoardState {
  seed: string;
  gridWidth: number;
  gridHeight: number;
  tiles: Record<string, BoardTile>;
  loop: Coord[];
  junctions: Coord[];
  branches: BranchDef[];
  start: Coord;
  actualLoopLength: number;
  eventEvery: number;
  growthMinPercent: number;
  growthMaxPercent: number;
}

export interface EncounterDef {
  id: string;
  type: EncounterType;
  weight: number;
  minBoardLevel?: number;
  maxBoardLevel?: number;
}

export interface ItemDef {
  id: string;
  name: string;
  rarity: ItemRarity;
  slot?: EquipmentSlot;
  stats?: Partial<PlayerStats>;
}

export interface RelicDef {
  id: string;
  name: string;
  rarity: ItemRarity;
  description: string;
  effects: string[];
}

export interface PlayerStats {
  maxHp: number;
  hp: number;
  maxMana: number;
  mana: number;
  attack: number;
  defense: number;
  luck: number;
  agility: number;
  intellect: number;
}

export interface PlayerState {
  stats: PlayerStats;
  equipment: Partial<Record<EquipmentSlot, ItemDef>>;
  inventory: ItemDef[];
  relics: RelicDef[];
  potions: number;
  potionCap: number;
}

export interface MapSeedState {
  seed: string;
  difficultyTier: number;
  createdAt: number;
  updatedAt: number;
  boardLevel: number;
  loopCount: number;
  plotProgress: Record<string, number>;
}

export interface RunState {
  seed: string;
  turn: number;
  boardLevel: number;
  currentTileId: string;
}

export function coordKey(x: number, y: number): string {
  return `${x},${y}`;
}
