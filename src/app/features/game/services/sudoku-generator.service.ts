import { inject, Injectable } from '@angular/core';
import { Difficulty, DIFFICULTY_REMOVALS, RawGrid } from '../../../core/models/sudoku.model';
import { SudokuDifficultyService } from './sudoku-difficulty.service';

type CandidateMask = number;

interface SolverCell {
  value: number;
  candidates: CandidateMask;
}

interface SolverState {
  grid: SolverCell[][];
  contradiction: boolean;
}

@Injectable({ providedIn: 'root' })
export class SudokuGeneratorService {
  private readonly difficultyService = inject(SudokuDifficultyService);

  generatePuzzle(difficulty: Difficulty): { puzzle: RawGrid; solution: RawGrid } {
    for (let attempt = 0; attempt < 30; attempt++) {
      const solution = this.generateSolvedGrid();
      const puzzle = this.carvePuzzle(this.deepCopyGrid(solution), difficulty);
      if (puzzle) return { puzzle, solution };
    }
    throw new Error(`Could not generate a ${difficulty} puzzle within the attempt limit.`);
  }

  private generateSolvedGrid(): RawGrid {
    const grid: RawGrid = Array.from({ length: 9 }, () => new Array(9).fill(0));
    this.fillGrid(grid);
    return grid;
  }

  private fillGrid(grid: RawGrid): boolean {
    const empty = this.findEmpty(grid);
    if (!empty) return true;

    const [row, col] = empty;
    const numbers = this.shuffleArray([1, 2, 3, 4, 5, 6, 7, 8, 9]);

    for (const num of numbers) {
      if (this.isValidPlacement(grid, row, col, num)) {
        grid[row][col] = num;
        if (this.fillGrid(grid)) return true;
        grid[row][col] = 0;
      }
    }

    return false;
  }

  private carvePuzzle(grid: RawGrid, difficulty: Difficulty): RawGrid | null {
    const positions = this.shuffleArray(
      Array.from({ length: 81 }, (_, i) => ({ row: Math.floor(i / 9), col: i % 9 }))
    );

    let removed = 0;
    let bestMatch: RawGrid | null = null;
    for (const pos of positions) {
      if (removed >= DIFFICULTY_REMOVALS[difficulty] && bestMatch) break;

      const backup = grid[pos.row][pos.col];
      grid[pos.row][pos.col] = 0;

      if (this.countSolutions(this.deepCopyGrid(grid), 2) !== 1) {
        grid[pos.row][pos.col] = backup;
        continue;
      }

      const analysis = this.difficultyService.analyze(grid);
      const requestedLevel = this.maxTechniqueLevel(difficulty);
      if (!analysis.solved || analysis.hardestLevel > requestedLevel) {
        grid[pos.row][pos.col] = backup;
        continue;
      }

      removed++;
      if (analysis.difficulty === difficulty) bestMatch = this.deepCopyGrid(grid);
    }

    return bestMatch;
  }

  private canSolveWithDifficulty(grid: RawGrid, difficulty: Difficulty): boolean {
    const maxTechniqueLevel = this.maxTechniqueLevel(difficulty);
    return this.solveWithTechniques(grid, maxTechniqueLevel);
  }

  private maxTechniqueLevel(difficulty: Difficulty): number {
    switch (difficulty) {
      case Difficulty.Easy:
        return 1;
      case Difficulty.Medium:
        return 2;
      case Difficulty.Hard:
        return 3;
      case Difficulty.Expert:
        return 4;
      default:
        return 1;
    }
  }

  private solveWithTechniques(grid: RawGrid, maxLevel: number): boolean {
    const state = this.buildSolverState(grid);
    if (state.contradiction) return false;

    let progress = true;
    while (progress) {
      progress = false;
      progress = this.applyNakedSingles(state) || progress;
      progress = this.applyHiddenSingles(state) || progress;

      if (maxLevel >= 2) {
        progress = this.applyLockedCandidates(state) || progress;
        progress = this.applyNakedPairs(state) || progress;
        progress = this.applyHiddenPairs(state) || progress;
      }

      if (maxLevel >= 3) {
        progress = this.applyPointingPairs(state) || progress;
        progress = this.applyXWing(state) || progress;
      }

      if (maxLevel >= 4) {
        progress = this.applySwordfish(state) || progress;
        progress = this.applyXYWing(state) || progress;
        progress = this.applyXYZWing(state) || progress;
      }

      if (state.contradiction) return false;
      if (this.isSolved(state)) return true;
    }

    return this.isSolved(state);
  }

  private buildSolverState(grid: RawGrid): SolverState {
    const solverGrid: SolverCell[][] = Array.from({ length: 9 }, (_, row) =>
      Array.from({ length: 9 }, (_, col) => ({
        value: grid[row][col],
        candidates: grid[row][col] === 0 ? this.fullCandidateMask() : 0,
      }))
    );

    const state: SolverState = { grid: solverGrid, contradiction: false };
    this.initializeCandidates(state);
    return state;
  }

  private initializeCandidates(state: SolverState): void {
    for (let row = 0; row < 9; row++) {
      for (let col = 0; col < 9; col++) {
        const cell = state.grid[row][col];
        if (cell.value === 0) {
          let mask = this.fullCandidateMask();
          for (let current = 0; current < 9; current++) {
            const rowValue = state.grid[row][current].value;
            const colValue = state.grid[current][col].value;
            if (rowValue) mask &= ~this.digitMask(rowValue);
            if (colValue) mask &= ~this.digitMask(colValue);
          }

          const boxRow = Math.floor(row / 3) * 3;
          const boxCol = Math.floor(col / 3) * 3;
          for (let r = boxRow; r < boxRow + 3; r++) {
            for (let c = boxCol; c < boxCol + 3; c++) {
              const value = state.grid[r][c].value;
              if (value) mask &= ~this.digitMask(value);
            }
          }

          cell.candidates = mask;
          if (mask === 0) {
            state.contradiction = true;
            return;
          }
        } else {
          if (this.isDuplicateFixedValue(state, row, col)) {
            state.contradiction = true;
            return;
          }
        }
      }
    }
  }

  private isDuplicateFixedValue(state: SolverState, row: number, col: number): boolean {
    const value = state.grid[row][col].value;
    if (value === 0) return false;

    for (let current = 0; current < 9; current++) {
      if (current !== col && state.grid[row][current].value === value) return true;
      if (current !== row && state.grid[current][col].value === value) return true;
    }

    const boxRow = Math.floor(row / 3) * 3;
    const boxCol = Math.floor(col / 3) * 3;
    for (let r = boxRow; r < boxRow + 3; r++) {
      for (let c = boxCol; c < boxCol + 3; c++) {
        if ((r !== row || c !== col) && state.grid[r][c].value === value) return true;
      }
    }

    return false;
  }

  private applyNakedSingles(state: SolverState): boolean {
    let changed = false;
    for (let row = 0; row < 9; row++) {
      for (let col = 0; col < 9; col++) {
        const cell = state.grid[row][col];
        if (cell.value === 0 && this.countBits(cell.candidates) === 1) {
          const value = this.singleCandidate(cell.candidates);
          if (this.setCellValue(state, row, col, value)) {
            changed = true;
          }
        }
      }
    }
    return changed;
  }

  private applyHiddenSingles(state: SolverState): boolean {
    let changed = false;
    for (let index = 0; index < 9; index++) {
      changed = this.applyHiddenSinglesInUnit(state, this.getRowCells(state, index)) || changed;
      changed = this.applyHiddenSinglesInUnit(state, this.getColCells(state, index)) || changed;
      changed = this.applyHiddenSinglesInUnit(state, this.getBoxCells(state, index)) || changed;
    }
    return changed;
  }

  private applyHiddenSinglesInUnit(state: SolverState, unit: { row: number; col: number }[]): boolean {
    let changed = false;
    for (let digit = 1; digit <= 9; digit++) {
      const mask = this.digitMask(digit);
      let lastCandidate: { row: number; col: number } | null = null;
      let candidateCount = 0;
      for (const position of unit) {
        const cell = state.grid[position.row][position.col];
        if (cell.value === 0 && (cell.candidates & mask) !== 0) {
          candidateCount++;
          lastCandidate = position;
          if (candidateCount > 1) break;
        }
      }
      if (candidateCount === 1 && lastCandidate) {
        const cell = state.grid[lastCandidate.row][lastCandidate.col];
        if (cell.value === 0) {
          if (this.setCellValue(state, lastCandidate.row, lastCandidate.col, digit)) {
            changed = true;
          }
        }
      }
    }
    return changed;
  }

  private applyLockedCandidates(state: SolverState): boolean {
    let changed = false;
    for (let box = 0; box < 9; box++) {
      const boxCells = this.getBoxCells(state, box);
      for (let digit = 1; digit <= 9; digit++) {
        const mask = this.digitMask(digit);
        const boxPositions = boxCells.filter(pos => state.grid[pos.row][pos.col].value === 0 && (state.grid[pos.row][pos.col].candidates & mask) !== 0);
        if (boxPositions.length === 0) continue;

        const sameRow = boxPositions.every(pos => pos.row === boxPositions[0].row);
        if (sameRow) {
          const row = boxPositions[0].row;
          const boxCols = new Set(boxPositions.map(pos => pos.col));
          for (let col = 0; col < 9; col++) {
            if (!boxCols.has(col) && this.removeCandidate(state, row, col, digit)) changed = true;
          }
        }

        const sameCol = boxPositions.every(pos => pos.col === boxPositions[0].col);
        if (sameCol) {
          const col = boxPositions[0].col;
          const boxRows = new Set(boxPositions.map(pos => pos.row));
          for (let row = 0; row < 9; row++) {
            if (!boxRows.has(row) && this.removeCandidate(state, row, col, digit)) changed = true;
          }
        }
      }
    }
    return changed;
  }

  private applyPointingPairs(state: SolverState): boolean {
    return this.applyLockedCandidates(state);
  }

  private applyNakedPairs(state: SolverState): boolean {
    let changed = false;
    for (let index = 0; index < 9; index++) {
      changed = this.applyNakedPairsInUnit(state, this.getRowCells(state, index)) || changed;
      changed = this.applyNakedPairsInUnit(state, this.getColCells(state, index)) || changed;
      changed = this.applyNakedPairsInUnit(state, this.getBoxCells(state, index)) || changed;
    }
    return changed;
  }

  private applyNakedPairsInUnit(state: SolverState, unit: { row: number; col: number }[]): boolean {
    let changed = false;
    const candidatesToPositions = new Map<CandidateMask, { row: number; col: number }[]>();
    for (const position of unit) {
      const cell = state.grid[position.row][position.col];
      if (cell.value === 0 && this.countBits(cell.candidates) === 2) {
        const existing = candidatesToPositions.get(cell.candidates) ?? [];
        existing.push(position);
        candidatesToPositions.set(cell.candidates, existing);
      }
    }

    for (const [mask, positions] of candidatesToPositions) {
      if (positions.length !== 2) continue;
      for (const position of unit) {
        if (positions.some(p => p.row === position.row && p.col === position.col)) continue;
        const cell = state.grid[position.row][position.col];
        if (cell.value === 0) {
          const newMask = cell.candidates & ~mask;
          if (newMask !== cell.candidates) {
            cell.candidates = newMask;
            changed = true;
          }
        }
      }
    }

    return changed;
  }

  private applyHiddenPairs(state: SolverState): boolean {
    let changed = false;
    for (let index = 0; index < 9; index++) {
      changed = this.applyHiddenPairsInUnit(state, this.getRowCells(state, index)) || changed;
      changed = this.applyHiddenPairsInUnit(state, this.getColCells(state, index)) || changed;
      changed = this.applyHiddenPairsInUnit(state, this.getBoxCells(state, index)) || changed;
    }
    return changed;
  }

  private applyHiddenPairsInUnit(state: SolverState, unit: { row: number; col: number }[]): boolean {
    let changed = false;
    const digitPositions: Map<number, { row: number; col: number }[]> = new Map();

    for (let digit = 1; digit <= 9; digit++) {
      const positions: { row: number; col: number }[] = [];
      const mask = this.digitMask(digit);
      for (const position of unit) {
        const cell = state.grid[position.row][position.col];
        if (cell.value === 0 && (cell.candidates & mask) !== 0) {
          positions.push(position);
        }
      }
      digitPositions.set(digit, positions);
    }

    for (let first = 1; first <= 8; first++) {
      for (let second = first + 1; second <= 9; second++) {
        const firstPositions = digitPositions.get(first) ?? [];
        const secondPositions = digitPositions.get(second) ?? [];
        if (firstPositions.length !== 2 || secondPositions.length !== 2) continue;
        if (!this.samePositions(firstPositions, secondPositions)) continue;

        const pairMask = this.digitMask(first) | this.digitMask(second);
        for (const position of firstPositions) {
          const cell = state.grid[position.row][position.col];
          const newMask = cell.candidates & pairMask;
          if (newMask !== cell.candidates) {
            cell.candidates = newMask;
            changed = true;
          }
        }
      }
    }

    return changed;
  }

  private applyXWing(state: SolverState): boolean {
    let changed = false;
    for (let digit = 1; digit <= 9; digit++) {
      changed = this.applyXWingForDigit(state, digit) || changed;
    }
    return changed;
  }

  private applyXWingForDigit(state: SolverState, digit: number): boolean {
    const rowPositions = Array.from({ length: 9 }, (_, row) => this.positionsWithCandidateInRow(state, row, digit));
    let changed = false;

    for (let first = 0; first < 8; first++) {
      if (rowPositions[first].length !== 2) continue;
      for (let second = first + 1; second < 9; second++) {
        if (rowPositions[second].length !== 2) continue;
        if (rowPositions[first][0] === rowPositions[second][0] && rowPositions[first][1] === rowPositions[second][1]) {
          for (let row = 0; row < 9; row++) {
            if (row === first || row === second) continue;
            for (const col of rowPositions[first]) {
              if (this.removeCandidate(state, row, col, digit)) changed = true;
            }
          }
        }
      }
    }

    const colPositions = Array.from({ length: 9 }, (_, col) => this.positionsWithCandidateInCol(state, col, digit));
    for (let first = 0; first < 8; first++) {
      if (colPositions[first].length !== 2) continue;
      for (let second = first + 1; second < 9; second++) {
        if (colPositions[second].length !== 2) continue;
        if (colPositions[first][0] === colPositions[second][0] && colPositions[first][1] === colPositions[second][1]) {
          for (let col = 0; col < 9; col++) {
            if (col === first || col === second) continue;
            for (const row of colPositions[first]) {
              if (this.removeCandidate(state, row, col, digit)) changed = true;
            }
          }
        }
      }
    }

    return changed;
  }

  private applySwordfish(state: SolverState): boolean {
    let changed = false;
    for (let digit = 1; digit <= 9; digit++) {
      changed = this.applySwordfishForDigit(state, digit) || changed;
    }
    return changed;
  }

  private applySwordfishForDigit(state: SolverState, digit: number): boolean {
    const rowPositions = Array.from({ length: 9 }, (_, row) => this.positionsWithCandidateInRow(state, row, digit));
    let changed = false;

    for (let a = 0; a < 7; a++) {
      for (let b = a + 1; b < 8; b++) {
        for (let c = b + 1; c < 9; c++) {
          const rows = [rowPositions[a], rowPositions[b], rowPositions[c]].filter(pos => pos.length > 1 && pos.length <= 3);
          const union = this.unionPositions(rows);
          if (rows.length === 3 && union.size === 3) {
            for (let row = 0; row < 9; row++) {
              if (row === a || row === b || row === c) continue;
              for (const col of union) {
                if (this.removeCandidate(state, row, col, digit)) changed = true;
              }
            }
          }
        }
      }
    }

    const colPositions = Array.from({ length: 9 }, (_, col) => this.positionsWithCandidateInCol(state, col, digit));
    for (let a = 0; a < 7; a++) {
      for (let b = a + 1; b < 8; b++) {
        for (let c = b + 1; c < 9; c++) {
          const cols = [colPositions[a], colPositions[b], colPositions[c]].filter(pos => pos.length > 1 && pos.length <= 3);
          const union = this.unionPositions(cols);
          if (cols.length === 3 && union.size === 3) {
            for (let col = 0; col < 9; col++) {
              if (col === a || col === b || col === c) continue;
              for (const row of union) {
                if (this.removeCandidate(state, row, col, digit)) changed = true;
              }
            }
          }
        }
      }
    }

    return changed;
  }

  private applyXYWing(state: SolverState): boolean {
    let changed = false;
    for (let row = 0; row < 9; row++) {
      for (let col = 0; col < 9; col++) {
        const pivot = state.grid[row][col];
        if (pivot.value !== 0 || this.countBits(pivot.candidates) !== 3) continue;

        const pivotDigits = this.maskToDigits(pivot.candidates);
        for (let i = 0; i < pivotDigits.length; i++) {
          for (let j = i + 1; j < pivotDigits.length; j++) {
            const z = pivotDigits.find(d => d !== pivotDigits[i] && d !== pivotDigits[j]);
            if (!z) continue;
            const wingA = this.findPeerWithPair(state, row, col, pivotDigits[i], pivotDigits[j]);
            const wingB = this.findPeerWithPair(state, row, col, pivotDigits[i], z);
            if (!wingA || !wingB || wingA.row === wingB.row && wingA.col === wingB.col) continue;

            for (let targetRow = 0; targetRow < 9; targetRow++) {
              for (let targetCol = 0; targetCol < 9; targetCol++) {
                if (this.seesBoth(wingA, wingB, targetRow, targetCol) && state.grid[targetRow][targetCol].value === 0) {
                  if (this.removeCandidate(state, targetRow, targetCol, pivotDigits[i])) changed = true;
                }
              }
            }
          }
        }
      }
    }
    return changed;
  }

  private applyXYZWing(state: SolverState): boolean {
    let changed = false;
    for (let row = 0; row < 9; row++) {
      for (let col = 0; col < 9; col++) {
        const pivot = state.grid[row][col];
        if (pivot.value !== 0 || this.countBits(pivot.candidates) !== 3) continue;

        const pivotDigits = this.maskToDigits(pivot.candidates);
        const pairMasks = this.pairMasksFromDigits(pivotDigits);
        const wings = pairMasks.map(mask => this.findPeerWithMask(state, row, col, mask)).filter(Boolean) as { row: number; col: number }[];
        if (wings.length < 2) continue;

        const commonTargets = this.findCommonPeers(wings);
        const removeDigit = pivotDigits[0];
        for (const target of commonTargets) {
          if (state.grid[target.row][target.col].value === 0) {
            if (this.removeCandidate(state, target.row, target.col, removeDigit)) changed = true;
          }
        }
      }
    }
    return changed;
  }

  private isSolved(state: SolverState): boolean {
    return state.grid.every(row => row.every(cell => cell.value !== 0));
  }

  private setCellValue(state: SolverState, row: number, col: number, value: number): boolean {
    const cell = state.grid[row][col];
    if (cell.value === value) return false;
    if (cell.value !== 0) {
      state.contradiction = true;
      return false;
    }

    cell.value = value;
    cell.candidates = 0;
    return this.removeCandidateFromPeers(state, row, col, value);
  }

  private removeCandidateFromPeers(state: SolverState, row: number, col: number, value: number): boolean {
    let changed = false;
    for (let current = 0; current < 9; current++) {
      if (current !== col && this.removeCandidate(state, row, current, value)) changed = true;
      if (current !== row && this.removeCandidate(state, current, col, value)) changed = true;
    }

    const boxRow = Math.floor(row / 3) * 3;
    const boxCol = Math.floor(col / 3) * 3;
    for (let r = boxRow; r < boxRow + 3; r++) {
      for (let c = boxCol; c < boxCol + 3; c++) {
        if ((r !== row || c !== col) && this.removeCandidate(state, r, c, value)) changed = true;
      }
    }

    return changed;
  }

  private removeCandidate(state: SolverState, row: number, col: number, digit: number): boolean {
    const cell = state.grid[row][col];
    if (cell.value === digit) {
      state.contradiction = true;
      return false;
    }
    if (cell.value !== 0) return false;

    const mask = this.digitMask(digit);
    if ((cell.candidates & mask) === 0) return false;

    cell.candidates &= ~mask;
    return true;
  }

  private getRowCells(state: SolverState, row: number): { row: number; col: number }[] {
    return Array.from({ length: 9 }, (_, col) => ({ row, col }));
  }

  private getColCells(state: SolverState, col: number): { row: number; col: number }[] {
    return Array.from({ length: 9 }, (_, row) => ({ row, col }));
  }

  private getBoxCells(state: SolverState, box: number): { row: number; col: number }[] {
    const boxRow = Math.floor(box / 3) * 3;
    const boxCol = (box % 3) * 3;
    const cells = [] as { row: number; col: number }[];
    for (let r = boxRow; r < boxRow + 3; r++) {
      for (let c = boxCol; c < boxCol + 3; c++) {
        cells.push({ row: r, col: c });
      }
    }
    return cells;
  }

  private positionsWithCandidateInRow(state: SolverState, row: number, digit: number): number[] {
    const result: number[] = [];
    const mask = this.digitMask(digit);
    for (let col = 0; col < 9; col++) {
      const cell = state.grid[row][col];
      if (cell.value === 0 && (cell.candidates & mask) !== 0) result.push(col);
    }
    return result;
  }

  private positionsWithCandidateInCol(state: SolverState, col: number, digit: number): number[] {
    const result: number[] = [];
    const mask = this.digitMask(digit);
    for (let row = 0; row < 9; row++) {
      const cell = state.grid[row][col];
      if (cell.value === 0 && (cell.candidates & mask) !== 0) result.push(row);
    }
    return result;
  }

  private unionPositions(positionsList: number[][]): Set<number> {
    const union = new Set<number>();
    for (const positions of positionsList) {
      for (const pos of positions) {
        union.add(pos);
      }
    }
    return union;
  }

  private findPeerWithPair(state: SolverState, row: number, col: number, first: number, second: number): { row: number; col: number } | null {
    const mask = this.digitMask(first) | this.digitMask(second);
    for (let peerRow = 0; peerRow < 9; peerRow++) {
      for (let peerCol = 0; peerCol < 9; peerCol++) {
        if (peerRow === row && peerCol === col) continue;
        if (!this.peers(row, col, peerRow, peerCol)) continue;
        const peerCell = state.grid[peerRow][peerCol];
        if (peerCell.value === 0 && peerCell.candidates === mask) {
          return { row: peerRow, col: peerCol };
        }
      }
    }
    return null;
  }

  private findPeerWithMask(state: SolverState, row: number, col: number, mask: CandidateMask): { row: number; col: number } | null {
    for (let peerRow = 0; peerRow < 9; peerRow++) {
      for (let peerCol = 0; peerCol < 9; peerCol++) {
        if (peerRow === row && peerCol === col) continue;
        if (!this.peers(row, col, peerRow, peerCol)) continue;
        const peerCell = state.grid[peerRow][peerCol];
        if (peerCell.value === 0 && peerCell.candidates === mask) {
          return { row: peerRow, col: peerCol };
        }
      }
    }
    return null;
  }

  private pairMasksFromDigits(digits: number[]): CandidateMask[] {
    const result: CandidateMask[] = [];
    for (let i = 0; i < digits.length; i++) {
      for (let j = i + 1; j < digits.length; j++) {
        result.push(this.digitMask(digits[i]) | this.digitMask(digits[j]));
      }
    }
    return result;
  }

  private findCommonPeers(cells: { row: number; col: number }[]): { row: number; col: number }[] {
    const candidates = new Set<string>();
    for (const cell of cells) {
      for (let row = 0; row < 9; row++) {
        for (let col = 0; col < 9; col++) {
          if (this.peers(cell.row, cell.col, row, col)) {
            candidates.add(`${row}-${col}`);
          }
        }
      }
    }

    const countMap = new Map<string, number>();
    for (const cell of cells) {
      for (let row = 0; row < 9; row++) {
        for (let col = 0; col < 9; col++) {
          if (this.peers(cell.row, cell.col, row, col)) {
            const key = `${row}-${col}`;
            countMap.set(key, (countMap.get(key) ?? 0) + 1);
          }
        }
      }
    }

    return Array.from(countMap.entries())
      .filter(([, count]) => count === cells.length)
      .map(([key]) => {
        const [row, col] = key.split('-').map(Number);
        return { row, col };
      });
  }

  private seesBoth(first: { row: number; col: number }, second: { row: number; col: number }, row: number, col: number): boolean {
    return this.peers(first.row, first.col, row, col) && this.peers(second.row, second.col, row, col);
  }

  private peers(row: number, col: number, otherRow: number, otherCol: number): boolean {
    if (row === otherRow && col === otherCol) return false;
    if (row === otherRow || col === otherCol) return true;
    const boxRow = Math.floor(row / 3);
    const boxCol = Math.floor(col / 3);
    const otherBoxRow = Math.floor(otherRow / 3);
    const otherBoxCol = Math.floor(otherCol / 3);
    return boxRow === otherBoxRow && boxCol === otherBoxCol;
  }

  private samePositions(first: { row: number; col: number }[], second: { row: number; col: number }[]): boolean {
    return first.length === second.length && first.every((pos, index) => pos.row === second[index].row && pos.col === second[index].col);
  }

  private digitMask(digit: number): CandidateMask {
    return 1 << (digit - 1);
  }

  private fullCandidateMask(): CandidateMask {
    return 0x1FF;
  }

  private countBits(mask: CandidateMask): number {
    let count = 0;
    let value = mask;
    while (value) {
      count += value & 1;
      value >>= 1;
    }
    return count;
  }

  private singleCandidate(mask: CandidateMask): number {
    for (let digit = 1; digit <= 9; digit++) {
      if (mask === this.digitMask(digit)) return digit;
    }
    return 0;
  }

  private maskToDigits(mask: CandidateMask): number[] {
    const digits: number[] = [];
    for (let digit = 1; digit <= 9; digit++) {
      if ((mask & this.digitMask(digit)) !== 0) digits.push(digit);
    }
    return digits;
  }

  private countSolutions(grid: RawGrid, maxSolutions: number): number {
    const empty = this.findEmpty(grid);
    if (!empty) return 1;

    const [row, col] = empty;
    let count = 0;

    for (let num = 1; num <= 9; num++) {
      if (this.isValidPlacement(grid, row, col, num)) {
        grid[row][col] = num;
        count += this.countSolutions(grid, maxSolutions - count);
        grid[row][col] = 0;
        if (count >= maxSolutions) return count;
      }
    }

    return count;
  }

  private findEmpty(grid: RawGrid): [number, number] | null {
    for (let row = 0; row < 9; row++) {
      for (let col = 0; col < 9; col++) {
        if (grid[row][col] === 0) return [row, col];
      }
    }
    return null;
  }

  private isValidPlacement(grid: RawGrid, row: number, col: number, num: number): boolean {
    for (let c = 0; c < 9; c++) {
      if (grid[row][c] === num) return false;
    }

    for (let r = 0; r < 9; r++) {
      if (grid[r][col] === num) return false;
    }

    const boxRow = Math.floor(row / 3) * 3;
    const boxCol = Math.floor(col / 3) * 3;
    for (let r = boxRow; r < boxRow + 3; r++) {
      for (let c = boxCol; c < boxCol + 3; c++) {
        if (grid[r][c] === num) return false;
      }
    }

    return true;
  }

  private shuffleArray<T>(arr: T[]): T[] {
    const shuffled = [...arr];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }

  private deepCopyGrid(grid: RawGrid): RawGrid {
    return grid.map(row => [...row]);
  }
}
