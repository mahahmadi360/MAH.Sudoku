import { Injectable } from '@angular/core';
import { Difficulty } from '../../../core/models/sudoku.model';
import { GeneratedPuzzle, PuzzleGenerator } from '../../../core/sudoku/puzzle-generator';

@Injectable({ providedIn: 'root' })
export class SudokuGeneratorService {
  private readonly generator = new PuzzleGenerator();

  /**
   * Returns a unique-solution puzzle that can be solved with the techniques of
   * `difficulty` and needs at least one technique of that level.
   */
  generatePuzzle(difficulty: Difficulty): GeneratedPuzzle {
    return this.generator.generate(difficulty);
  }
}
