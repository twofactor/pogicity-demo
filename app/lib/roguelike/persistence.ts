import { MapSeedState } from "./types";

const KEY_PREFIX = "pogicity_roguelike_seed";

export function seedStorageKey(seed: string, difficultyTier: number): string {
  return `${KEY_PREFIX}_${difficultyTier}_${seed}`;
}

export function loadSeedState(
  seed: string,
  difficultyTier: number
): MapSeedState {
  const now = Date.now();
  if (typeof window === "undefined") {
    return {
      seed,
      difficultyTier,
      createdAt: now,
      updatedAt: now,
      boardLevel: 1,
      loopCount: 0,
      plotProgress: {},
    };
  }

  const key = seedStorageKey(seed, difficultyTier);
  const stored = window.localStorage.getItem(key);
  if (!stored) {
    return {
      seed,
      difficultyTier,
      createdAt: now,
      updatedAt: now,
      boardLevel: 1,
      loopCount: 0,
      plotProgress: {},
    };
  }

  try {
    const parsed = JSON.parse(stored) as MapSeedState;
    return {
      seed,
      difficultyTier,
      createdAt: parsed.createdAt ?? now,
      updatedAt: parsed.updatedAt ?? now,
      boardLevel: parsed.boardLevel ?? 1,
      loopCount: parsed.loopCount ?? 0,
      plotProgress: parsed.plotProgress ?? {},
    };
  } catch {
    return {
      seed,
      difficultyTier,
      createdAt: now,
      updatedAt: now,
      boardLevel: 1,
      loopCount: 0,
      plotProgress: {},
    };
  }
}

export function saveSeedState(state: MapSeedState): void {
  if (typeof window === "undefined") return;
  const key = seedStorageKey(state.seed, state.difficultyTier);
  const nextState = {
    ...state,
    updatedAt: Date.now(),
  };
  window.localStorage.setItem(key, JSON.stringify(nextState));
}
