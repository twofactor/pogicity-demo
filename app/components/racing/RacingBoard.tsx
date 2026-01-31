"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Modal from "../ui/Modal";
import { playClickSound } from "@/app/utils/sounds";

const HAND_SIZE = 5;
const ACTION_POINTS = 1;
const MAX_ACTION_POINTS = 1;
const TRACK_LENGTH = 120;
const MIN_ENEMIES = 3;
const MAX_ENEMIES = 15;
const MAX_LOG = 80;
const PODIUM_PLACES = 3;
const CARD_DRAFT_CHOICES = 3;
const CONSUMABLE_CHANCE = 0.25;
const PART_CHANCE = 0.12;

const POSITION_PAYOUT: Record<number, number> = {
  1: 120,
  2: 80,
  3: 50,
};

type StatusType = "boost" | "draft" | "slow";

type Status = {
  type: StatusType;
  amount: number;
  turns: number;
};

type TargetType = "leader" | "selected" | "random";

type CardEffect =
  | { type: "advance"; distance: number }
  | { type: "buff"; status: Status }
  | { type: "attack"; damage: number; slow?: number; target: TargetType }
  | { type: "attackPosition"; damage: number; slow?: number }
  | { type: "repair"; amount: number }
  | { type: "cleanse"; status: StatusType }
  | { type: "ap"; amount: number };

type CardDef = {
  id: string;
  name: string;
  cost: number;
  text: string;
  effects: CardEffect[];
  tag: "speed" | "buff" | "attack" | "utility";
};

type CardInstance = CardDef & { uid: string };

type EnemyAI = "aggressive" | "speed" | "trickster";

type CarState = {
  id: string;
  name: string;
  isPlayer: boolean;
  hp: number;
  maxHp: number;
  speed: number;
  position: number;
  statuses: Status[];
  sprite: string;
  ai?: EnemyAI;
  isOut?: boolean;
};

type Phase = "player" | "finished";

type GameState = {
  raceId: string;
  turn: number;
  ap: number;
  deck: CardInstance[];
  hand: CardInstance[];
  discard: CardInstance[];
  cars: CarState[];
  log: string[];
  phase: Phase;
  winner?: "player" | "enemy";
  selectedTargetId: string | null;
};

type RunNodeType = "race" | "elite" | "boss";

type RunNode = {
  id: string;
  type: RunNodeType;
  label: string;
  difficulty: number;
};

type CarPartSlot = "tires" | "engine" | "armor";

type CarPartDef = {
  id: string;
  name: string;
  slot: CarPartSlot;
  detail: string;
  speed?: number;
  maxHp?: number;
};

type ConsumableDef = {
  id: string;
  name: string;
  detail: string;
};

type RunState = {
  map: RunNode[];
  nodeIndex: number;
  deckList: string[];
  gold: number;
  consumables: ConsumableDef[];
  parts: Record<CarPartSlot, CarPartDef | null>;
  isComplete: boolean;
};

type PostRaceVictoryState = {
  type: "victory";
  raceId: string;
  placement: number;
  money: number;
  cards: CardDef[];
  consumable?: ConsumableDef;
  part?: CarPartDef;
  cardChoice: string | "skip" | null;
  consumableChoice: boolean | null;
  partChoice: string | "skip" | null;
};

type PostRaceDefeatState = {
  type: "defeat";
  raceId: string;
  placement: number;
};

type PostRaceState = PostRaceVictoryState | PostRaceDefeatState;

type EnemyActionId =
  | "surge"
  | "sprint"
  | "ram"
  | "sabotage"
  | "draft"
  | "driveby";

type EnemyActionDef = {
  id: EnemyActionId;
  name: string;
  kind: "advance" | "attack" | "slow" | "buff" | "advance-attack";
  distance?: number;
  damage?: number;
  slow?: number;
  status?: Status;
};

const CARD_LIBRARY: Record<string, CardDef> = {
  throttle: {
    id: "throttle",
    name: "Throttle",
    cost: 1,
    text: "Advance 8.",
    effects: [{ type: "advance", distance: 8 }],
    tag: "speed",
  },
  nitro: {
    id: "nitro",
    name: "Nitro Burst",
    cost: 1,
    text: "Advance 14.",
    effects: [{ type: "advance", distance: 14 }],
    tag: "speed",
  },
  apex: {
    id: "apex",
    name: "Apex Line",
    cost: 1,
    text: "Gain Draft +3 for 2 turns.",
    effects: [
      { type: "buff", status: { type: "draft", amount: 3, turns: 2 } },
    ],
    tag: "buff",
  },
  turbo: {
    id: "turbo",
    name: "Turbo Charger",
    cost: 1,
    text: "Gain Boost +35% for 2 turns.",
    effects: [
      { type: "buff", status: { type: "boost", amount: 0.35, turns: 2 } },
    ],
    tag: "buff",
  },
  slipstream: {
    id: "slipstream",
    name: "Slipstream",
    cost: 1,
    text: "Advance 6. Gain Boost +20% for 1 turn.",
    effects: [
      { type: "advance", distance: 6 },
      { type: "buff", status: { type: "boost", amount: 0.2, turns: 1 } },
    ],
    tag: "speed",
  },
  oil: {
    id: "oil",
    name: "Oil Slick",
    cost: 1,
    text: "Slow the leading enemy by 4 for 1 turn.",
    effects: [{ type: "attack", damage: 0, slow: 4, target: "leader" }],
    tag: "attack",
  },
  bump: {
    id: "bump",
    name: "Bumper Hit",
    cost: 1,
    text: "Deal 5 damage and slow a target by 2 for 1 turn.",
    effects: [{ type: "attack", damage: 5, slow: 2, target: "selected" }],
    tag: "attack",
  },
  sideswipe: {
    id: "sideswipe",
    name: "Sideswipe",
    cost: 1,
    text: "Advance 4. Deal 3 damage to enemies at your position.",
    effects: [
      { type: "advance", distance: 4 },
      { type: "attackPosition", damage: 3 },
    ],
    tag: "attack",
  },
  pit: {
    id: "pit",
    name: "Pit Stop",
    cost: 1,
    text: "Repair 6 HP and remove Slow.",
    effects: [
      { type: "repair", amount: 6 },
      { type: "cleanse", status: "slow" },
    ],
    tag: "utility",
  },
  overclock: {
    id: "overclock",
    name: "Overclock",
    cost: 1,
    text: "Gain Boost +25% for 1 turn. Apply Slow 2 for 1 turn.",
    effects: [
      { type: "buff", status: { type: "boost", amount: 0.25, turns: 1 } },
      { type: "buff", status: { type: "slow", amount: 2, turns: 1 } },
    ],
    tag: "utility",
  },
};

const STARTER_DECK_LIST = [
  "throttle",
  "throttle",
  "throttle",
  "nitro",
  "nitro",
  "apex",
  "apex",
  "turbo",
  "slipstream",
  "slipstream",
  "oil",
  "oil",
  "bump",
  "sideswipe",
  "pit",
  "overclock",
];

const RUN_MAP_TEMPLATE: Array<Pick<RunNode, "type" | "label" | "difficulty">> = [
  { type: "race", label: "Qualifier", difficulty: 1 },
  { type: "race", label: "Sprint", difficulty: 1 },
  { type: "race", label: "Circuit", difficulty: 2 },
  { type: "elite", label: "Rival Crew", difficulty: 3 },
  { type: "race", label: "Night Run", difficulty: 3 },
  { type: "elite", label: "Showdown", difficulty: 4 },
  { type: "boss", label: "Grand Prix", difficulty: 5 },
];

const NODE_TYPE_LABEL: Record<RunNodeType, string> = {
  race: "R",
  elite: "E",
  boss: "B",
};

const NODE_TYPE_NAME: Record<RunNodeType, string> = {
  race: "Race",
  elite: "Elite",
  boss: "Boss",
};

const CONSUMABLE_POOL: ConsumableDef[] = [
  { id: "nitro-can", name: "Nitro Can", detail: "Gain Boost +40% for 1 turn." },
  { id: "patch-kit", name: "Patch Kit", detail: "Repair 8 HP." },
  {
    id: "smoke-bomb",
    name: "Smoke Bomb",
    detail: "Apply Slow 3 to cars at your position.",
  },
];

const CAR_PART_POOL: CarPartDef[] = [
  {
    id: "slick-tires",
    name: "Slick Tires",
    slot: "tires",
    detail: "+0.3 speed.",
    speed: 0.3,
  },
  {
    id: "all-weather",
    name: "All-Weather Tires",
    slot: "tires",
    detail: "+0.15 speed, +2 max HP.",
    speed: 0.15,
    maxHp: 2,
  },
  {
    id: "turbocharger",
    name: "Turbocharger",
    slot: "engine",
    detail: "+0.25 speed.",
    speed: 0.25,
  },
  {
    id: "v8-block",
    name: "V8 Block",
    slot: "engine",
    detail: "+0.1 speed, +4 max HP.",
    speed: 0.1,
    maxHp: 4,
  },
  {
    id: "roll-cage",
    name: "Roll Cage",
    slot: "armor",
    detail: "+7 max HP.",
    maxHp: 7,
  },
  {
    id: "reinforced-frame",
    name: "Reinforced Frame",
    slot: "armor",
    detail: "+4 max HP, +0.05 speed.",
    maxHp: 4,
    speed: 0.05,
  },
];

const ENEMY_TEMPLATES: Array<
  Pick<CarState, "name" | "maxHp" | "sprite" | "ai" | "speed">
> = [
    {
      name: "Crimson Viper",
      maxHp: 18,
      speed: 1.4,
      sprite: "/cars/jeepe.png",
      ai: "aggressive",
    },
    {
      name: "Blue Streak",
      maxHp: 16,
      speed: 1.6,
      sprite: "/cars/jeeps.png",
      ai: "speed",
    },
    {
      name: "Neon Ghost",
      maxHp: 14,
      speed: 1.8,
      sprite: "/cars/jeepn.png",
      ai: "trickster",
    },
    {
      name: "Rust Rocket",
      maxHp: 17,
      speed: 1.2,
      sprite: "/cars/jeepw.png",
      ai: "speed",
    },
    {
      name: "Iron Jack",
      maxHp: 20,
      speed: 1.1,
      sprite: "/cars/jeepe.png",
      ai: "aggressive",
    },
];

const ENEMY_ACTIONS: Record<EnemyActionId, EnemyActionDef> = {
  surge: { id: "surge", name: "Surge", kind: "advance", distance: 7 },
  sprint: { id: "sprint", name: "Sprint", kind: "advance", distance: 11 },
  ram: { id: "ram", name: "Ram", kind: "attack", damage: 4, slow: 2 },
  driveby: {
    id: "driveby",
    name: "Drive-by",
    kind: "advance-attack",
    distance: 3,
    damage: 3,
  },
  sabotage: { id: "sabotage", name: "Sabotage", kind: "slow", slow: 4 },
  draft: {
    id: "draft",
    name: "Draft",
    kind: "buff",
    status: { type: "boost", amount: 0.25, turns: 1 },
  },
};

const RULES_TEXT = `Turn Based Racing

- Draw 5 cards each turn. You have 1 action point.
- Play 1 card per turn to advance, buff, or attack.
- Speed multiplies movement distance (Speed 2 moves twice as far).
- Multiple cars can share a position; some attacks hit cars at your position.
- Podium finish (top 3) advances the run and pays gold.
- Rewards: card draft (default), consumables (uncommon), parts (rare).
- Unplayed cards are discarded at end of turn. Draw 5 new cards next turn.
- When the deck is empty, the discard pile shuffles back in.
- Enemy cars act after you each turn, choosing from their AI actions.
- First to reach ${TRACK_LENGTH} meters wins. Wrecked cars drop out.`;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const makeId = (prefix: string) =>
  `${prefix}-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`;

const makeCardInstance = (def: CardDef): CardInstance => ({
  ...def,
  uid: makeId(def.id),
});

const shuffle = <T,>(items: T[]): T[] => {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
};

const drawCards = (
  deck: CardInstance[],
  discard: CardInstance[],
  count: number
) => {
  let nextDeck = [...deck];
  let nextDiscard = [...discard];
  const hand: CardInstance[] = [];

  for (let i = 0; i < count; i += 1) {
    if (nextDeck.length === 0) {
      if (nextDiscard.length === 0) {
        break;
      }
      nextDeck = shuffle(nextDiscard);
      nextDiscard = [];
    }

    const card = nextDeck.shift();
    if (!card) {
      break;
    }
    hand.push(card);
  }

  return { deck: nextDeck, discard: nextDiscard, hand };
};

const createDeckFromList = (deckList: string[]) =>
  deckList.map((id) =>
    makeCardInstance(CARD_LIBRARY[id] ?? CARD_LIBRARY.throttle)
  );

const createRunMap = (): RunNode[] =>
  RUN_MAP_TEMPLATE.map((node) => ({
    id: makeId("node"),
    ...node,
  }));

const createRunState = (): RunState => ({
  map: createRunMap(),
  nodeIndex: 0,
  deckList: [...STARTER_DECK_LIST],
  gold: 0,
  consumables: [],
  parts: {
    tires: null,
    engine: null,
    armor: null,
  },
  isComplete: false,
});

const drawRewardCards = (count: number) => {
  const pool = shuffle(Object.values(CARD_LIBRARY));
  return pool.slice(0, count);
};

const rollConsumable = () => {
  if (Math.random() > CONSUMABLE_CHANCE) return undefined;
  return CONSUMABLE_POOL[Math.floor(Math.random() * CONSUMABLE_POOL.length)];
};

const rollCarPart = () => {
  if (Math.random() > PART_CHANCE) return undefined;
  return CAR_PART_POOL[Math.floor(Math.random() * CAR_PART_POOL.length)];
};

const getNodeEnemyCount = (node: RunNode) =>
  clamp(4 + node.difficulty * 2, MIN_ENEMIES, MAX_ENEMIES);

const getPlayerStatsFromParts = (
  parts: RunState["parts"]
): { speed: number; maxHp: number } => {
  let speedBonus = 0;
  let maxHpBonus = 0;

  Object.values(parts).forEach((part) => {
    if (!part) return;
    speedBonus += part.speed ?? 0;
    maxHpBonus += part.maxHp ?? 0;
  });

  return {
    speed: Math.max(0.6, 1 + speedBonus),
    maxHp: Math.max(10, 24 + maxHpBonus),
  };
};

const getPlayer = (cars: CarState[]) => cars.find((car) => car.isPlayer);

const getActiveEnemies = (cars: CarState[]) =>
  cars.filter((car) => !car.isPlayer && !car.isOut);

const getEnemiesAtPosition = (cars: CarState[], position: number) =>
  getActiveEnemies(cars).filter((car) => car.position === position);

const getPlayerAtPosition = (cars: CarState[], position: number) => {
  const player = getPlayer(cars);
  if (!player || player.isOut) return null;
  return player.position === position ? player : null;
};

const getPlacement = (cars: CarState[]) => {
  const ordered = [...cars].sort((a, b) => {
    if (a.isOut && !b.isOut) return 1;
    if (!a.isOut && b.isOut) return -1;
    return b.position - a.position;
  });
  const playerIndex = ordered.findIndex((car) => car.isPlayer);
  if (playerIndex === -1) return ordered.length + 1;
  return playerIndex + 1;
};

const getPayoutForPlacement = (placement: number) =>
  POSITION_PAYOUT[placement] ?? 25;

const isRewardComplete = (reward: PostRaceVictoryState) => {
  const cardDone = reward.cardChoice !== null;
  const consumableDone = reward.consumable
    ? reward.consumableChoice !== null
    : true;
  const partDone = reward.part ? reward.partChoice !== null : true;
  return cardDone && consumableDone && partDone;
};

const getLeaderEnemy = (cars: CarState[]) => {
  const enemies = getActiveEnemies(cars);
  if (enemies.length === 0) return null;
  return enemies.reduce((leader, car) =>
    car.position > leader.position ? car : leader
  );
};

const getTargetEnemy = (
  cars: CarState[],
  targetId: string | null,
  target: TargetType
) => {
  const enemies = getActiveEnemies(cars);
  if (enemies.length === 0) return null;
  if (target === "selected" && targetId) {
    const selected = enemies.find((car) => car.id === targetId);
    if (selected) return selected;
  }
  if (target === "random") {
    return enemies[Math.floor(Math.random() * enemies.length)];
  }
  return enemies.reduce((leader, car) =>
    car.position > leader.position ? car : leader
  );
};

const updateCar = (
  cars: CarState[],
  id: string,
  updater: (car: CarState) => CarState
) => cars.map((car) => (car.id === id ? updater(car) : car));

const getModifiers = (statuses: Status[]) => {
  let multiplier = 1;
  let bonus = 0;
  let slow = 0;

  statuses.forEach((status) => {
    if (status.type === "boost") {
      multiplier += status.amount;
    } else if (status.type === "draft") {
      bonus += status.amount;
    } else if (status.type === "slow") {
      slow += status.amount;
    }
  });

  return { multiplier, bonus, slow };
};

const advanceCar = (car: CarState, baseDistance: number) => {
  const { multiplier, bonus, slow } = getModifiers(car.statuses);
  const speedAdjusted = baseDistance * car.speed;
  const adjusted = Math.max(
    0,
    Math.round(speedAdjusted * multiplier + bonus - slow)
  );
  const nextPosition = Math.min(TRACK_LENGTH, car.position + adjusted);
  return { car: { ...car, position: nextPosition }, moved: adjusted };
};

const addStatus = (car: CarState, status: Status) => ({
  ...car,
  statuses: [...car.statuses, { ...status }],
});

const removeStatus = (car: CarState, statusType: StatusType) => ({
  ...car,
  statuses: car.statuses.filter((status) => status.type !== statusType),
});

const decayStatuses = (car: CarState) => ({
  ...car,
  statuses: car.statuses
    .map((status) => ({ ...status, turns: status.turns - 1 }))
    .filter((status) => status.turns > 0),
});

const applyDamage = (car: CarState, damage: number) => {
  const nextHp = Math.max(0, car.hp - damage);
  return { ...car, hp: nextHp, isOut: nextHp === 0 ? true : car.isOut };
};

const healCar = (car: CarState, amount: number) => ({
  ...car,
  hp: Math.min(car.maxHp, car.hp + amount),
});

const checkWinner = (cars: CarState[]) => {
  const player = getPlayer(cars);
  if (!player) return null;
  if (player.position >= TRACK_LENGTH) return "player";
  if (player.hp <= 0) return "enemy";
  const enemies = getActiveEnemies(cars);
  if (enemies.length === 0) return "player";
  if (enemies.some((enemy) => enemy.position >= TRACK_LENGTH)) return "enemy";
  return null;
};

const pickEnemyAction = (ai: EnemyAI): EnemyActionId => {
  const roll = Math.random();
  if (ai === "speed") {
    if (roll < 0.55) return "sprint";
    if (roll < 0.75) return "surge";
    if (roll < 0.9) return "driveby";
    return "draft";
  }
  if (ai === "aggressive") {
    if (roll < 0.35) return "ram";
    if (roll < 0.65) return "driveby";
    if (roll < 0.85) return "surge";
    return "sabotage";
  }
  if (roll < 0.35) return "sabotage";
  if (roll < 0.6) return "driveby";
  if (roll < 0.8) return "surge";
  return "draft";
};

const createEnemies = (count: number, difficulty: number) => {
  const clamped = clamp(count, MIN_ENEMIES, MAX_ENEMIES);
  const hpMultiplier = 1 + difficulty * 0.08;
  const speedMultiplier = 1 + difficulty * 0.03;
  const enemies: CarState[] = [];
  for (let i = 0; i < clamped; i += 1) {
    const template =
      ENEMY_TEMPLATES[Math.floor(Math.random() * ENEMY_TEMPLATES.length)];
    const boostedHp = Math.max(8, Math.round(template.maxHp * hpMultiplier));
    const boostedSpeed = Math.max(
      0.6,
      Number((template.speed * speedMultiplier).toFixed(2))
    );
    enemies.push({
      id: makeId("enemy"),
      name: `${template.name} ${i + 1}`,
      isPlayer: false,
      hp: boostedHp,
      maxHp: boostedHp,
      speed: boostedSpeed,
      position: 0,
      statuses: [],
      sprite: template.sprite,
      ai: template.ai,
    });
  }
  return enemies;
};

const createGameState = (runState: RunState): GameState => {
  const node = runState.map[runState.nodeIndex];
  const enemyCount = getNodeEnemyCount(node);
  const deck = shuffle(createDeckFromList(runState.deckList));
  const { deck: nextDeck, hand, discard } = drawCards(deck, [], HAND_SIZE);
  const playerStats = getPlayerStatsFromParts(runState.parts);
  return {
    raceId: makeId("race"),
    turn: 1,
    ap: ACTION_POINTS,
    deck: nextDeck,
    hand,
    discard,
    cars: [
      {
        id: makeId("player"),
        name: "Player",
        isPlayer: true,
        hp: playerStats.maxHp,
        maxHp: playerStats.maxHp,
        speed: playerStats.speed,
        position: 0,
        statuses: [],
        sprite: "/cars/taxie.png",
      },
      ...createEnemies(enemyCount, node.difficulty),
    ],
    log: [`${NODE_TYPE_NAME[node.type]}: ${node.label}.`],
    phase: "player",
    winner: undefined,
    selectedTargetId: null,
  };
};

const formatStatus = (status: Status) => {
  if (status.type === "boost") {
    return `Boost +${Math.round(status.amount * 100)}% (${status.turns})`;
  }
  if (status.type === "draft") {
    return `Draft +${status.amount} (${status.turns})`;
  }
  return `Slow -${status.amount} (${status.turns})`;
};

const tagColor = (tag: CardDef["tag"]) => {
  if (tag === "speed") return "#3b8249";
  if (tag === "buff") return "#3b6a82";
  if (tag === "attack") return "#8b3b3b";
  return "#6b6b3b";
};

export default function RacingBoard() {
  const initialRunRef = useRef<RunState | null>(null);
  const rewardedRaceRef = useRef<string | null>(null);
  if (!initialRunRef.current) {
    initialRunRef.current = createRunState();
  }

  const [rulesOpen, setRulesOpen] = useState(false);
  const [runState, setRunState] = useState<RunState>(initialRunRef.current);
  const [game, setGame] = useState<GameState>(() =>
    createGameState(initialRunRef.current as RunState)
  );
  const [postRace, setPostRace] = useState<PostRaceState | null>(null);

  const player = useMemo(() => getPlayer(game.cars), [game.cars]);
  const leader = useMemo(() => getLeaderEnemy(game.cars), [game.cars]);
  const currentNode = useMemo(
    () => runState.map[runState.nodeIndex],
    [runState.map, runState.nodeIndex]
  );
  const isFinalNode = runState.nodeIndex >= runState.map.length - 1;

  const restartRun = useCallback(() => {
    const nextRun = createRunState();
    setRunState(nextRun);
    setGame(createGameState(nextRun));
    setPostRace(null);
    playClickSound();
  }, []);

  const continueRun = useCallback(() => {
    setPostRace(null);
    setRunState((prev) => {
      const nextIndex = prev.nodeIndex + 1;
      const isComplete = nextIndex >= prev.map.length;
      const nextState = {
        ...prev,
        nodeIndex: Math.min(nextIndex, prev.map.length - 1),
        isComplete,
      };
      if (!isComplete) {
        setGame(createGameState(nextState));
      }
      return nextState;
    });
    playClickSound();
  }, []);

  const updateSelectedTarget = useCallback((targetId: string | null) => {
    setGame((prev) => ({ ...prev, selectedTargetId: targetId }));
  }, []);

  useEffect(() => {
    if (game.phase !== "finished") return;
    if (rewardedRaceRef.current === game.raceId) return;

    const placement = getPlacement(game.cars);
    const playerCar = getPlayer(game.cars);
    const isAlive = playerCar ? !playerCar.isOut : false;
    const isPodium = placement <= PODIUM_PLACES;

    if (isAlive && isPodium) {
      const money = getPayoutForPlacement(placement);
      const rewardCards = drawRewardCards(CARD_DRAFT_CHOICES);
      const rewardConsumable = rollConsumable();
      const rewardPart = rollCarPart();
      setRunState((prev) => ({ ...prev, gold: prev.gold + money }));
      rewardedRaceRef.current = game.raceId;
      setPostRace({
        type: "victory",
        raceId: game.raceId,
        placement,
        money,
        cards: rewardCards,
        consumable: rewardConsumable,
        part: rewardPart,
        cardChoice: null,
        consumableChoice: rewardConsumable ? null : false,
        partChoice: rewardPart ? null : "skip",
      });
    } else {
      rewardedRaceRef.current = game.raceId;
      setPostRace({
        type: "defeat",
        raceId: game.raceId,
        placement,
      });
    }
  }, [game.cars, game.phase, game.raceId]);

  const chooseCard = useCallback((cardId: string) => {
    setPostRace((prev) => {
      if (!prev || prev.type !== "victory" || prev.cardChoice) return prev;
      return { ...prev, cardChoice: cardId };
    });
    setRunState((prev) => ({ ...prev, deckList: [...prev.deckList, cardId] }));
    playClickSound();
  }, []);

  const skipCard = useCallback(() => {
    setPostRace((prev) => {
      if (!prev || prev.type !== "victory" || prev.cardChoice) return prev;
      return { ...prev, cardChoice: "skip" };
    });
    playClickSound();
  }, []);

  const claimConsumable = useCallback((consumable: ConsumableDef) => {
    setPostRace((prev) => {
      if (!prev || prev.type !== "victory" || !prev.consumable) return prev;
      if (prev.consumableChoice !== null) return prev;
      return { ...prev, consumableChoice: true };
    });
    setRunState((prev) => ({
      ...prev,
      consumables: [...prev.consumables, consumable],
    }));
    playClickSound();
  }, []);

  const skipConsumable = useCallback(() => {
    setPostRace((prev) => {
      if (!prev || prev.type !== "victory" || !prev.consumable) return prev;
      if (prev.consumableChoice !== null) return prev;
      return { ...prev, consumableChoice: false };
    });
    playClickSound();
  }, []);

  const equipPart = useCallback((part: CarPartDef) => {
    setPostRace((prev) => {
      if (!prev || prev.type !== "victory" || !prev.part) return prev;
      if (prev.partChoice !== null) return prev;
      return { ...prev, partChoice: part.id };
    });
    setRunState((prev) => ({
      ...prev,
      parts: { ...prev.parts, [part.slot]: part },
    }));
    playClickSound();
  }, []);

  const skipPart = useCallback(() => {
    setPostRace((prev) => {
      if (!prev || prev.type !== "victory" || !prev.part) return prev;
      if (prev.partChoice !== null) return prev;
      return { ...prev, partChoice: "skip" };
    });
    playClickSound();
  }, []);

  const playCard = useCallback((card: CardInstance) => {
    setGame((prev) => {
      if (prev.phase !== "player") return prev;
      if (card.cost > prev.ap) return prev;

      const cardIndex = prev.hand.findIndex((item) => item.uid === card.uid);
      if (cardIndex === -1) return prev;

      let nextCars = [...prev.cars];
      let nextAp = prev.ap - card.cost;
      const logEntries: string[] = [];

      card.effects.forEach((effect) => {
        if (effect.type === "advance") {
          const playerCar = getPlayer(nextCars);
          if (!playerCar || playerCar.isOut) return;
          const { car, moved } = advanceCar(playerCar, effect.distance);
          nextCars = updateCar(nextCars, playerCar.id, () => car);
          logEntries.push(`${card.name}: +${moved} meters.`);
        } else if (effect.type === "buff") {
          const playerCar = getPlayer(nextCars);
          if (!playerCar || playerCar.isOut) return;
          nextCars = updateCar(nextCars, playerCar.id, (car) =>
            addStatus(car, effect.status)
          );
          logEntries.push(`${card.name}: ${formatStatus(effect.status)} added.`);
        } else if (effect.type === "attack") {
          const target = getTargetEnemy(
            nextCars,
            prev.selectedTargetId,
            effect.target
          );
          if (!target) {
            logEntries.push(`${card.name}: No target.`);
            return;
          }
          nextCars = updateCar(nextCars, target.id, (car) => {
            let updated = car;
            if (effect.damage > 0) {
              updated = applyDamage(updated, effect.damage);
            }
            if (effect.slow && effect.slow > 0) {
              updated = addStatus(updated, {
                type: "slow",
                amount: effect.slow,
                turns: 1,
              });
            }
            return updated;
          });
          const attackParts = [];
          if (effect.damage > 0) attackParts.push(`-${effect.damage} HP`);
          if (effect.slow && effect.slow > 0)
            attackParts.push(`Slow ${effect.slow}`);
          logEntries.push(
            `${card.name}: ${target.name} ${attackParts.join(", ")}.`
          );
        } else if (effect.type === "attackPosition") {
          const playerCar = getPlayer(nextCars);
          if (!playerCar || playerCar.isOut) return;
          const targets = getEnemiesAtPosition(nextCars, playerCar.position);
          if (targets.length === 0) {
            logEntries.push(`${card.name}: No enemies at your position.`);
            return;
          }
          const targetNames: string[] = [];
          targets.forEach((target) => {
            targetNames.push(target.name);
            nextCars = updateCar(nextCars, target.id, (car) => {
              let updated = car;
              if (effect.damage > 0) {
                updated = applyDamage(updated, effect.damage);
              }
              if (effect.slow && effect.slow > 0) {
                updated = addStatus(updated, {
                  type: "slow",
                  amount: effect.slow,
                  turns: 1,
                });
              }
              return updated;
            });
          });
          const attackParts = [];
          if (effect.damage > 0) attackParts.push(`-${effect.damage} HP`);
          if (effect.slow && effect.slow > 0)
            attackParts.push(`Slow ${effect.slow}`);
          logEntries.push(
            `${card.name}: ${attackParts.join(", ")} on ${targetNames.join(
              ", "
            )}.`
          );
        } else if (effect.type === "repair") {
          const playerCar = getPlayer(nextCars);
          if (!playerCar || playerCar.isOut) return;
          nextCars = updateCar(nextCars, playerCar.id, (car) =>
            healCar(car, effect.amount)
          );
          logEntries.push(`${card.name}: +${effect.amount} HP.`);
        } else if (effect.type === "cleanse") {
          const playerCar = getPlayer(nextCars);
          if (!playerCar || playerCar.isOut) return;
          nextCars = updateCar(nextCars, playerCar.id, (car) =>
            removeStatus(car, effect.status)
          );
          logEntries.push(`${card.name}: Cleansed ${effect.status}.`);
        } else if (effect.type === "ap") {
          nextAp = Math.min(MAX_ACTION_POINTS, nextAp + effect.amount);
          logEntries.push(`${card.name}: +${effect.amount} AP.`);
        }
      });

      const nextHand = prev.hand.filter((item) => item.uid !== card.uid);
      const nextDiscard = [...prev.discard, card];
      const winner = checkWinner(nextCars);
      const nextLog = [...prev.log, ...logEntries];
      if (winner) {
        nextLog.push(
          winner === "player"
            ? "Finish line crossed. You win the race."
            : "Enemy takes the flag."
        );
      }

      const validTarget = prev.selectedTargetId
        ? nextCars.find(
            (car) =>
              car.id === prev.selectedTargetId && !car.isPlayer && !car.isOut
          )
          ? prev.selectedTargetId
          : null
        : null;

      return {
        ...prev,
        hand: nextHand,
        discard: nextDiscard,
        cars: nextCars,
        ap: nextAp,
        log: nextLog.slice(-MAX_LOG),
        phase: winner ? "finished" : prev.phase,
        winner: winner ?? prev.winner,
        selectedTargetId: validTarget,
      };
    });
    playClickSound();
  }, []);

  const endTurn = useCallback(() => {
    setGame((prev) => {
      if (prev.phase !== "player") return prev;

      let nextCars = [...prev.cars];
      let nextLog = [...prev.log, "Turn ends. Enemy actions."];

      const enemies = getActiveEnemies(nextCars);
      let winner: "player" | "enemy" | null = null;

      for (const enemy of enemies) {
        if (enemy.isOut) continue;
        const actionId = pickEnemyAction(enemy.ai ?? "trickster");
        const action = ENEMY_ACTIONS[actionId];

        if (action.kind === "advance" && action.distance) {
          const { car, moved } = advanceCar(enemy, action.distance);
          nextCars = updateCar(nextCars, enemy.id, () => car);
          nextLog.push(`${enemy.name}: ${action.name} +${moved} meters.`);
        } else if (action.kind === "advance-attack" && action.distance) {
          const { car, moved } = advanceCar(enemy, action.distance);
          nextCars = updateCar(nextCars, enemy.id, () => car);
          nextLog.push(`${enemy.name}: ${action.name} +${moved} meters.`);
          const target = getPlayerAtPosition(nextCars, car.position);
          if (target) {
            nextCars = updateCar(nextCars, target.id, (playerCar) => {
              let updated = playerCar;
              if (action.damage && action.damage > 0) {
                updated = applyDamage(updated, action.damage);
              }
              if (action.slow && action.slow > 0) {
                updated = addStatus(updated, {
                  type: "slow",
                  amount: action.slow,
                  turns: 1,
                });
              }
              return updated;
            });
            const attackParts = [];
            if (action.damage && action.damage > 0)
              attackParts.push(`-${action.damage} HP`);
            if (action.slow && action.slow > 0)
              attackParts.push(`Slow ${action.slow}`);
            nextLog.push(
              `${enemy.name}: ${action.name} hits player (${attackParts.join(
                ", "
              )}).`
            );
          } else {
            nextLog.push(`${enemy.name}: ${action.name} finds no target.`);
          }
        } else if (action.kind === "buff" && action.status) {
          nextCars = updateCar(nextCars, enemy.id, (car) =>
            addStatus(car, action.status as Status)
          );
          nextLog.push(
            `${enemy.name}: ${action.name} (${formatStatus(action.status)}).`
          );
        } else if (action.kind === "attack") {
          const playerCar = getPlayer(nextCars);
          if (!playerCar || playerCar.isOut) continue;
          nextCars = updateCar(nextCars, playerCar.id, (car) => {
            let updated = car;
            if (action.damage && action.damage > 0) {
              updated = applyDamage(updated, action.damage);
            }
            if (action.slow && action.slow > 0) {
              updated = addStatus(updated, {
                type: "slow",
                amount: action.slow,
                turns: 1,
              });
            }
            return updated;
          });
          const attackParts = [];
          if (action.damage && action.damage > 0)
            attackParts.push(`-${action.damage} HP`);
          if (action.slow && action.slow > 0)
            attackParts.push(`Slow ${action.slow}`);
          nextLog.push(
            `${enemy.name}: ${action.name} on player (${attackParts.join(", ")}).`
          );
        } else if (action.kind === "slow" && action.slow) {
          const playerCar = getPlayer(nextCars);
          if (!playerCar || playerCar.isOut) continue;
          nextCars = updateCar(nextCars, playerCar.id, (car) =>
            addStatus(car, { type: "slow", amount: action.slow ?? 0, turns: 1 })
          );
          nextLog.push(`${enemy.name}: ${action.name} Slow ${action.slow}.`);
        }

        winner = checkWinner(nextCars);
        if (winner) break;
      }

      nextCars = nextCars.map((car) => decayStatuses(car));

      if (!winner) {
        winner = checkWinner(nextCars);
      }

      if (winner) {
        nextLog.push(
          winner === "player"
            ? "Finish line crossed. You win the race."
            : "Enemy takes the flag."
        );
        return {
          ...prev,
          cars: nextCars,
          log: nextLog.slice(-MAX_LOG),
          phase: "finished",
          winner,
        };
      }

      const discard = [...prev.discard, ...prev.hand];
      const draw = drawCards(prev.deck, discard, HAND_SIZE);

      const validTarget = prev.selectedTargetId
        ? nextCars.find(
            (car) =>
              car.id === prev.selectedTargetId && !car.isPlayer && !car.isOut
          )
          ? prev.selectedTargetId
          : null
        : null;

      return {
        ...prev,
        turn: prev.turn + 1,
        ap: ACTION_POINTS,
        deck: draw.deck,
        hand: draw.hand,
        discard: draw.discard,
        cars: nextCars,
        log: nextLog.slice(-MAX_LOG),
        selectedTargetId: validTarget,
      };
    });
    playClickSound();
  }, []);

  return (
    <div
      style={{
        width: "100vw",
        height: "100vh",
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div className="rct-frame">
        <div className="rct-titlebar">
          <span>Turn Based Racing</span>
        </div>
        <div
          className="rct-panel"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <div className="rct-inset" style={{ padding: "6px 10px" }}>
              Turn {game.turn}
            </div>
            <div className="rct-inset" style={{ padding: "6px 10px" }}>
              Action {game.ap}/{MAX_ACTION_POINTS}
            </div>
            <div className="rct-inset" style={{ padding: "6px 10px" }}>
              Deck {game.deck.length}
            </div>
            <div className="rct-inset" style={{ padding: "6px 10px" }}>
              Discard {game.discard.length}
            </div>
            <div className="rct-inset" style={{ padding: "6px 10px" }}>
              Hand {game.hand.length}/{HAND_SIZE}
            </div>
          </div>

          <div
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            <div className="rct-inset" style={{ padding: "6px 10px" }}>
              Node {NODE_TYPE_NAME[currentNode.type]}: {currentNode.label}
            </div>
            <div className="rct-inset" style={{ padding: "6px 10px" }}>
              Gold {runState.gold}
            </div>
            <button className="rct-button" onClick={restartRun}>
              Restart Run
            </button>
            <button className="rct-button" onClick={() => setRulesOpen(true)}>
              Rules
            </button>
          </div>
          <div
            style={{
              width: "100%",
              display: "flex",
              flexWrap: "wrap",
              gap: 6,
              alignItems: "center",
            }}
          >
            {runState.map.map((node, index) => {
              const isCurrent = index === runState.nodeIndex;
              const isCleared = index < runState.nodeIndex;
              const background =
                node.type === "boss"
                  ? "#6b3b3b"
                  : node.type === "elite"
                    ? "#6b5b3b"
                    : "var(--rct-panel-light)";
              return (
                <div
                  key={node.id}
                  className="rct-inset"
                  style={{
                    padding: "4px 8px",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    border: isCurrent
                      ? "2px solid #d6b35b"
                      : "1px solid var(--rct-panel-light)",
                    background,
                    opacity: isCleared ? 0.5 : 1,
                  }}
                >
                  <span style={{ fontWeight: 700 }}>
                    {NODE_TYPE_LABEL[node.type]}
                  </span>
                  <span style={{ fontSize: 12 }}>{node.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          gap: 12,
          flex: 1,
          flexWrap: "wrap",
          minHeight: 0,
        }}
      >
        <div
          className="rct-frame"
          style={{
            flex: "2 1 520px",
            minWidth: 280,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div className="rct-titlebar">Track</div>
          <div
            className="rct-panel"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              overflowY: "auto",
              flex: 1,
            }}
          >
            {game.cars.map((car) => {
              const percent = Math.min(
                100,
                Math.round((car.position / TRACK_LENGTH) * 100)
              );
              const isTarget =
                !car.isPlayer && car.id === game.selectedTargetId;
              return (
                <div
                  key={car.id}
                  className="rct-inset"
                  onClick={() => !car.isPlayer && updateSelectedTarget(car.id)}
                  style={{
                    padding: 8,
                    display: "grid",
                    gridTemplateColumns: "auto 1fr auto",
                    gap: 8,
                    alignItems: "center",
                    cursor: car.isPlayer ? "default" : "pointer",
                    opacity: car.isOut ? 0.45 : 1,
                    border:
                      isTarget && !car.isOut
                        ? "2px solid #d6b35b"
                        : "1px solid var(--rct-panel-light)",
                  }}
                >
                  <img
                    src={car.sprite}
                    alt={car.name}
                    width={32}
                    height={32}
                    style={{ imageRendering: "pixelated" }}
                  />
                  <div style={{ display: "flex", flexDirection: "column" }}>
                    <div style={{ fontWeight: 700 }}>{car.name}</div>
                    <div
                      style={{
                        height: 10,
                        background: "var(--rct-status-bg)",
                        border: "1px solid var(--rct-frame-dark)",
                        marginTop: 4,
                      }}
                    >
                      <div
                        style={{
                          width: `${percent}%`,
                          height: "100%",
                          background: car.isPlayer ? "#6fbf6f" : "#bf6f6f",
                        }}
                      />
                    </div>
                    <div style={{ fontSize: 12, marginTop: 4 }}>
                      {car.position}m / {TRACK_LENGTH}m | HP {car.hp}/
                      {car.maxHp} | SPD {car.speed.toFixed(1)}
                    </div>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                      fontSize: 11,
                      minWidth: 120,
                    }}
                  >
                    {car.statuses.length === 0 ? (
                      <span style={{ opacity: 0.7 }}>No buffs</span>
                    ) : (
                      car.statuses.map((status, index) => (
                        <span key={`${car.id}-status-${index}`}>
                          {formatStatus(status)}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div
          className="rct-frame"
          style={{
            flex: "1 1 320px",
            minWidth: 260,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div className="rct-titlebar">Race Intel</div>
          <div
            className="rct-panel"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              flex: 1,
            }}
          >
            <div className="rct-inset" style={{ padding: 8 }}>
              <div>Finish Line: {TRACK_LENGTH} meters</div>
              <div>
                Leader: {leader ? `${leader.name} (${leader.position}m)` : "-"}
              </div>
              <div>
                Target:{" "}
                {game.selectedTargetId
                  ? game.cars.find((car) => car.id === game.selectedTargetId)
                      ?.name
                  : "None"}
              </div>
              <div>
                Phase: {game.phase === "player" ? "Player Turn" : "Race Over"}
              </div>
            </div>

            <div className="rct-inset" style={{ padding: 8 }}>
              <div>
                Run Node: {NODE_TYPE_NAME[currentNode.type]} |{" "}
                {currentNode.label}
              </div>
              <div>Deck Size: {runState.deckList.length}</div>
              <div>Consumables: {runState.consumables.length}</div>
              {runState.consumables.length > 0 && (
                <div style={{ fontSize: 12 }}>
                  {runState.consumables.map((item) => item.name).join(", ")}
                </div>
              )}
              <div style={{ marginTop: 6, fontWeight: 700 }}>Parts</div>
              {(
                Object.entries(runState.parts) as Array<
                  [CarPartSlot, CarPartDef | null]
                >
              ).map(([slot, part]) => (
                <div key={slot} style={{ fontSize: 12 }}>
                  {slot}: {part ? part.name : "None"}
                </div>
              ))}
            </div>

            <div
              className="rct-inset"
              style={{
                padding: 8,
                background: "var(--rct-status-bg)",
                color: "var(--rct-text-light)",
                overflowY: "auto",
                flex: 1,
                fontSize: 12,
                lineHeight: 1.4,
              }}
            >
              {game.log.slice(-18).map((entry, index) => (
                <div key={`log-${index}`}>{entry}</div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {postRace?.type === "victory" && (
        <div className="rct-frame">
          <div className="rct-titlebar">Post Race Rewards</div>
          <div
            className="rct-panel"
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className="rct-inset" style={{ padding: 8 }}>
              <div>Placement: #{postRace.placement}</div>
              <div>Prize Money: +{postRace.money} gold</div>
            </div>

            <div className="rct-inset" style={{ padding: 8 }}>
              <div style={{ fontWeight: 700 }}>Card Draft</div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                  gap: 8,
                  marginTop: 8,
                }}
              >
                {postRace.cards.map((card) => (
                  <button
                    key={`reward-card-${card.id}`}
                    className="rct-panel"
                    disabled={postRace.cardChoice !== null}
                    onClick={() => chooseCard(card.id)}
                    style={{
                      textAlign: "left",
                      padding: 10,
                      minHeight: 110,
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                      cursor:
                        postRace.cardChoice !== null
                          ? "not-allowed"
                          : "pointer",
                      opacity: postRace.cardChoice !== null ? 0.6 : 1,
                      border: `2px solid ${tagColor(card.tag)}`,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontWeight: 700,
                      }}
                    >
                      <span>{card.name}</span>
                      <span
                        style={{
                          padding: "2px 6px",
                          background: "var(--rct-frame-dark)",
                          color: "var(--rct-text-light)",
                          borderRadius: 2,
                        }}
                      >
                        {card.cost}
                      </span>
                    </div>
                    <div style={{ fontSize: 12 }}>{card.text}</div>
                    <div style={{ fontSize: 11, opacity: 0.8 }}>
                      {card.tag.toUpperCase()}
                    </div>
                  </button>
                ))}
              </div>
              <div style={{ marginTop: 8 }}>
                <button
                  className="rct-button"
                  disabled={postRace.cardChoice !== null}
                  onClick={skipCard}
                >
                  Skip Card
                </button>
              </div>
            </div>

            {postRace.consumable && (
              <div className="rct-inset" style={{ padding: 8 }}>
                <div style={{ fontWeight: 700 }}>Bonus Consumable</div>
                <div style={{ marginTop: 6 }}>
                  {postRace.consumable.name}: {postRace.consumable.detail}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <button
                    className="rct-button"
                    disabled={postRace.consumableChoice !== null}
                    onClick={() => claimConsumable(postRace.consumable)}
                  >
                    Claim
                  </button>
                  <button
                    className="rct-button"
                    disabled={postRace.consumableChoice !== null}
                    onClick={skipConsumable}
                  >
                    Skip
                  </button>
                </div>
              </div>
            )}

            {postRace.part && (
              <div className="rct-inset" style={{ padding: 8 }}>
                <div style={{ fontWeight: 700 }}>Rare Car Part</div>
                <div style={{ marginTop: 6 }}>
                  Slot: {postRace.part.slot}
                </div>
                <div>
                  {postRace.part.name}: {postRace.part.detail}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <button
                    className="rct-button"
                    disabled={postRace.partChoice !== null}
                    onClick={() => equipPart(postRace.part)}
                  >
                    Equip
                  </button>
                  <button
                    className="rct-button"
                    disabled={postRace.partChoice !== null}
                    onClick={skipPart}
                  >
                    Skip
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                className="rct-button"
                onClick={continueRun}
                disabled={!isRewardComplete(postRace)}
              >
                {isFinalNode ? "Finish Run" : "Continue"}
              </button>
            </div>
          </div>
        </div>
      )}

      {postRace?.type === "defeat" && (
        <div className="rct-frame">
          <div className="rct-titlebar">Run Over</div>
          <div
            className="rct-panel"
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className="rct-inset" style={{ padding: 8 }}>
              <div>Placement: #{postRace.placement}</div>
              <div>The run ends here. Try again?</div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button className="rct-button" onClick={restartRun}>
                Restart Run
              </button>
            </div>
          </div>
        </div>
      )}

      {runState.isComplete && !postRace && (
        <div className="rct-frame">
          <div className="rct-titlebar">Run Complete</div>
          <div
            className="rct-panel"
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className="rct-inset" style={{ padding: 8 }}>
              <div>Champion crowned. Total Gold: {runState.gold}</div>
              <div>Final Deck Size: {runState.deckList.length}</div>
              <div>Consumables Collected: {runState.consumables.length}</div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button className="rct-button" onClick={restartRun}>
                Start New Run
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="rct-frame" style={{ minHeight: 0 }}>
        <div className="rct-titlebar">Hand</div>
        <div
          className="rct-panel"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: 8,
              maxHeight: 200,
              overflowY: "auto",
            }}
          >
            {game.hand.length === 0 ? (
              <div className="rct-inset" style={{ padding: 12 }}>
                No cards in hand.
              </div>
            ) : (
              game.hand.map((card) => {
                const canPlay = game.phase === "player" && card.cost <= game.ap;
                return (
                  <button
                    key={card.uid}
                    className="rct-panel"
                    disabled={!canPlay}
                    onClick={() => playCard(card)}
                    style={{
                      textAlign: "left",
                      padding: 10,
                      minHeight: 120,
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                      cursor: canPlay ? "pointer" : "not-allowed",
                      opacity: canPlay ? 1 : 0.5,
                      border: `2px solid ${tagColor(card.tag)}`,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontWeight: 700,
                      }}
                    >
                      <span>{card.name}</span>
                      <span
                        style={{
                          padding: "2px 6px",
                          background: "var(--rct-frame-dark)",
                          color: "var(--rct-text-light)",
                          borderRadius: 2,
                        }}
                      >
                        {card.cost}
                      </span>
                    </div>
                    <div style={{ fontSize: 12 }}>{card.text}</div>
                    <div style={{ fontSize: 11, opacity: 0.8 }}>
                      {card.tag.toUpperCase()}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <button
              className="rct-button"
              onClick={endTurn}
              disabled={game.phase !== "player"}
            >
              End Turn
            </button>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {player && (
                <div className="rct-inset" style={{ padding: "6px 10px" }}>
                  Player {player.position}m | HP {player.hp}/{player.maxHp} | SPD{" "}
                  {player.speed.toFixed(1)}
                </div>
              )}
              {game.phase === "finished" && (
                <div
                  className="rct-inset"
                  style={{
                    padding: "6px 10px",
                    background: "var(--rct-frame-dark)",
                    color: "var(--rct-text-light)",
                  }}
                >
                  {game.winner === "player" ? "Victory" : "Defeat"}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <Modal
        isVisible={rulesOpen}
        title="Race Rules"
        message={RULES_TEXT}
        onClose={() => setRulesOpen(false)}
        confirmText="Got it"
      />
    </div>
  );
}
