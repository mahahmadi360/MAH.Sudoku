import { Difficulty, DifficultyAnalysis, RawGrid, SolveStep } from '../models/sudoku.model';
import { CandidateGrid } from './candidate-grid';
import { TECHNIQUES, Technique } from './techniques';

/** Highest technique tier each difficulty is allowed to need. */
export const DIFFICULTY_TIER: Record<Difficulty, number> = {
  [Difficulty.Easy]: 1,
  [Difficulty.Medium]: 2,
  [Difficulty.Hard]: 3,
  [Difficulty.Expert]: 4,
};

const TIER_DIFFICULTY: Record<number, Difficulty> = {
  1: Difficulty.Easy,
  2: Difficulty.Medium,
  3: Difficulty.Hard,
  4: Difficulty.Expert,
};

export const tierToDifficulty = (tier: number): Difficulty => TIER_DIFFICULTY[Math.min(4, Math.max(1, tier))];

const TECHNIQUES_BY_TIER: readonly (readonly Technique[])[] = [0, 1, 2, 3, 4].map(tier =>
  TECHNIQUES.filter(t => t.tier <= tier),
);

export interface LogicalSolveResult extends DifficultyAnalysis {
  /** Final state; fully filled when `solved` is true. */
  grid: CandidateGrid;
}

/**
 * Solves a puzzle the way a person would: always use the simplest technique
 * that makes progress, and only techniques up to `maxTier`.
 *
 * Every technique is a sound deduction, so reaching a full grid also proves
 * the puzzle has exactly one solution. No separate uniqueness check is needed.
 */
export function solveLogically(input: RawGrid | CandidateGrid, maxTier = 4): LogicalSolveResult {
  const grid = input instanceof CandidateGrid ? input.clone() : CandidateGrid.fromRaw(input);
  const techniques = TECHNIQUES_BY_TIER[Math.min(4, Math.max(0, maxTier))];
  const steps: SolveStep[] = [];
  let hardestLevel = 0;
  let score = 0;

  while (!grid.invalid && grid.emptyCount > 0) {
    let progressed = false;
    for (const technique of techniques) {
      const change = technique.apply(grid);
      if (grid.invalid) break;
      if (!change) continue;
      steps.push({ technique: technique.id, placements: change.placements, eliminations: change.eliminations });
      hardestLevel = Math.max(hardestLevel, technique.tier);
      score += technique.score + change.eliminations;
      progressed = true;
      break;
    }
    if (!progressed) break;
  }

  const solved = grid.solved;
  return {
    solved,
    difficulty: solved ? tierToDifficulty(hardestLevel) : null,
    hardestLevel,
    score,
    steps,
    grid,
  };
}
