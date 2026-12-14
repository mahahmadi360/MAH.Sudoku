import { Injectable } from '@angular/core';
import { DifficultyAnalysis, RawGrid } from '../../../core/models/sudoku.model';
import { solveLogically } from '../../../core/sudoku/logical-solver';

/** Rates a puzzle by the hardest human technique needed to solve it. */
@Injectable({ providedIn: 'root' })
export class SudokuDifficultyService {
  /**
   * @param maxTier Only use techniques up to this tier (1 easy … 4 expert).
   *                A puzzle that needs more is reported as unsolved.
   */
  analyze(grid: RawGrid, maxTier = 4): DifficultyAnalysis {
    const { grid: _state, ...analysis } = solveLogically(grid, maxTier);
    return analysis;
  }
}
