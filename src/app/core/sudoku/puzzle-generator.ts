import { Difficulty, DifficultyAnalysis, RawGrid } from '../models/sudoku.model';
import { bit, BOXES, boxOf, COLS, colOf, FULL_MASK, PEERS, rowOf, ROWS, singleDigit } from './geometry';
import { DIFFICULTY_TIER, solveLogically } from './logical-solver';

export type RandomSource = () => number;

export interface GeneratedPuzzle {
  puzzle: RawGrid;
  solution: RawGrid;
  analysis: DifficultyAnalysis;
}

export interface GeneratorOptions {
  /** Random source in [0, 1). Defaults to Math.random; pass a seeded one for reproducible puzzles. */
  random?: RandomSource;
  /** How many solved grids to try before falling back to the closest puzzle found. */
  maxAttempts?: number;
}

/** Minimum number of empty cells per difficulty. */
export const DIFFICULTY_MIN_EMPTY: Record<Difficulty, number> = {
  [Difficulty.Easy]: 36,
  [Difficulty.Medium]: 45,
  [Difficulty.Hard]: 50,
  [Difficulty.Expert]: 52,
};

/** Easy puzzles stop removing once they reach this many empty cells, so they stay relaxed. */
const EASY_MAX_EMPTY = 42;

interface Candidate {
  puzzle: Uint8Array;
  tier: number;
  empty: number;
}

/**
 * Builds puzzles by digging holes in a random solved grid.
 *
 * After each hole the puzzle is checked with only the techniques allowed for
 * the requested difficulty. If those techniques can no longer finish it, the
 * digit goes back and the next cell is tried. The puzzle therefore never needs
 * anything harder than its mode, and uniqueness comes for free (see
 * solveLogically).
 *
 * Most holes are cheap: if the removed digit is a naked or hidden single in
 * the new givens, placing it back is the first step a solver takes, and the
 * rest of the solve is unchanged. Only the other holes run the full solver.
 */
export class PuzzleGenerator {
  private readonly random: RandomSource;
  private readonly maxAttempts: number;

  constructor(options: GeneratorOptions = {}) {
    this.random = options.random ?? Math.random;
    this.maxAttempts = options.maxAttempts ?? 60;
  }

  generate(difficulty: Difficulty): GeneratedPuzzle {
    const targetTier = DIFFICULTY_TIER[difficulty];
    let fallback: { candidate: Candidate; solution: Uint8Array } | null = null;

    for (let attempt = 0; attempt < this.maxAttempts; attempt++) {
      const solution = this.randomSolvedGrid();
      const candidate = this.dig(solution, difficulty);
      if (candidate.tier === targetTier && candidate.empty >= DIFFICULTY_MIN_EMPTY[difficulty]) {
        return this.finish(candidate.puzzle, solution, targetTier);
      }
      if (!fallback || this.closer(candidate, fallback.candidate)) fallback = { candidate, solution };
    }

    // Extremely unlikely: return the closest puzzle found. It is still never harder than requested.
    return this.finish(fallback!.candidate.puzzle, fallback!.solution, targetTier);
  }

  private closer(a: Candidate, b: Candidate): boolean {
    return a.tier !== b.tier ? a.tier > b.tier : a.empty > b.empty;
  }

  private finish(puzzle: Uint8Array, solution: Uint8Array, maxTier: number): GeneratedPuzzle {
    const raw = toRaw(puzzle);
    const { grid: _grid, ...analysis } = solveLogically(raw, maxTier);
    return { puzzle: raw, solution: toRaw(solution), analysis };
  }

  /** Removes cells one by one, keeping only removals the allowed techniques can still undo. */
  private dig(solution: Uint8Array, difficulty: Difficulty): Candidate {
    const targetTier = DIFFICULTY_TIER[difficulty];
    const minEmpty = DIFFICULTY_MIN_EMPTY[difficulty];
    const maxEmpty = difficulty === Difficulty.Easy ? EASY_MAX_EMPTY : 81;
    const puzzle = Uint8Array.from(solution);
    let tier = 1;
    let empty = 0;

    for (const index of this.shuffle(Array.from({ length: 81 }, (_, i) => i))) {
      if (empty >= maxEmpty) break;
      if (tier === targetTier && empty >= minEmpty && difficulty !== Difficulty.Expert) break;

      const digit = puzzle[index];
      puzzle[index] = 0;

      if (isImmediateSingle(puzzle, index, digit)) {
        empty++;
        continue;
      }

      const result = solveLogically(toRaw(puzzle), targetTier);
      if (result.solved) {
        empty++;
        tier = Math.max(1, result.hardestLevel);
      } else {
        puzzle[index] = digit;
      }
    }

    return { puzzle, tier, empty };
  }

  private randomSolvedGrid(): Uint8Array {
    const grid = new Uint8Array(81);
    const fill = (index: number): boolean => {
      if (index === 81) return true;
      let used = 0;
      for (const peer of PEERS[index]) if (grid[peer]) used |= bit(grid[peer]);
      for (const digit of this.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9])) {
        if (used & bit(digit)) continue;
        grid[index] = digit;
        if (fill(index + 1)) return true;
      }
      grid[index] = 0;
      return false;
    };
    fill(0);
    return grid;
  }

  private shuffle<T>(values: T[]): T[] {
    for (let i = values.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [values[i], values[j]] = [values[j], values[i]];
    }
    return values;
  }
}

/**
 * True when `digit` is forced into `index` straight from the givens, as a
 * naked single or a hidden single in its row, column or box.
 */
function isImmediateSingle(puzzle: Uint8Array, index: number, digit: number): boolean {
  if (singleDigit(givenCandidates(puzzle, index)) === digit) return true;
  const mask = bit(digit);
  for (const unit of [ROWS[rowOf(index)], COLS[colOf(index)], BOXES[boxOf(index)]]) {
    if (unit.every(i => i === index || puzzle[i] !== 0 || (givenCandidates(puzzle, i) & mask) === 0)) return true;
  }
  return false;
}

function givenCandidates(puzzle: Uint8Array, index: number): number {
  let mask = FULL_MASK;
  for (const peer of PEERS[index]) if (puzzle[peer]) mask &= ~bit(puzzle[peer]);
  return mask;
}

function toRaw(cells: Uint8Array): RawGrid {
  return Array.from({ length: 9 }, (_, r) => Array.from(cells.subarray(r * 9, r * 9 + 9)));
}

/** Small seeded PRNG (mulberry32) for reproducible puzzles and tests. */
export function seededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
