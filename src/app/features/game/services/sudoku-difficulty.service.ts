import { Injectable } from '@angular/core';
import {
  Difficulty,
  DifficultyAnalysis,
  RawGrid,
  SolveStep,
  SolvingTechnique,
} from '../../../core/models/sudoku.model';

type Mask = number;
interface Pos { row: number; col: number }
interface Cell { value: number; candidates: Mask }
interface State { cells: Cell[][]; invalid: boolean }

interface TechniqueDefinition {
  technique: SolvingTechnique;
  level: number;
  score: number;
  apply: (state: State) => Change | null;
}

interface Change {
  placements: number;
  eliminations: number;
}

const FULL_MASK = 0x1ff;

@Injectable({ providedIn: 'root' })
export class SudokuDifficultyService {
  analyze(grid: RawGrid): DifficultyAnalysis {
    const state = this.createState(grid);
    const steps: SolveStep[] = [];
    let hardestLevel = 0;
    let score = 0;

    if (state.invalid) return { solved: false, difficulty: null, hardestLevel, score, steps };

    while (!this.isSolved(state)) {
      let progressed = false;
      for (const definition of this.techniques()) {
        const change = definition.apply(state);
        if (!change) continue;

        steps.push({ technique: definition.technique, ...change });
        hardestLevel = Math.max(hardestLevel, definition.level);
        score += definition.score + change.eliminations;
        progressed = true;
        break;
      }
      if (state.invalid || !progressed) break;
    }

    const solved = !state.invalid && this.isSolved(state);
    return {
      solved,
      difficulty: solved ? this.levelToDifficulty(Math.max(1, hardestLevel)) : null,
      hardestLevel,
      score,
      steps,
    };
  }

  private techniques(): TechniqueDefinition[] {
    return [
      this.definition(SolvingTechnique.FullHouse, 1, 1, s => this.applyFullHouse(s)),
      this.definition(SolvingTechnique.NakedSingle, 1, 1, s => this.applyNakedSingle(s)),
      this.definition(SolvingTechnique.HiddenSingle, 1, 2, s => this.applyHiddenSingle(s)),
      this.definition(SolvingTechnique.Pointing, 2, 4, s => this.applyPointing(s)),
      this.definition(SolvingTechnique.Claiming, 2, 4, s => this.applyClaiming(s)),
      this.definition(SolvingTechnique.NakedPair, 2, 5, s => this.applyNakedSubset(s, 2)),
      this.definition(SolvingTechnique.HiddenPair, 2, 6, s => this.applyHiddenSubset(s, 2)),
      this.definition(SolvingTechnique.NakedTriple, 2, 8, s => this.applyNakedSubset(s, 3)),
      this.definition(SolvingTechnique.HiddenTriple, 3, 10, s => this.applyHiddenSubset(s, 3)),
      this.definition(SolvingTechnique.NakedQuad, 3, 12, s => this.applyNakedSubset(s, 4)),
      this.definition(SolvingTechnique.HiddenQuad, 3, 14, s => this.applyHiddenSubset(s, 4)),
      this.definition(SolvingTechnique.XWing, 3, 16, s => this.applyFish(s, 2)),
      this.definition(SolvingTechnique.Skyscraper, 3, 18, s => this.applySkyscraper(s)),
      this.definition(SolvingTechnique.TwoStringKite, 3, 20, s => this.applyTwoStringKite(s)),
      this.definition(SolvingTechnique.Swordfish, 4, 24, s => this.applyFish(s, 3)),
      this.definition(SolvingTechnique.XYWing, 4, 26, s => this.applyXYWing(s)),
      this.definition(SolvingTechnique.SimpleColoring, 4, 30, s => this.applySimpleColoring(s)),
      this.definition(SolvingTechnique.EmptyRectangle, 4, 32, s => this.applyEmptyRectangle(s)),
    ];
  }

  private definition(
    technique: SolvingTechnique,
    level: number,
    score: number,
    apply: (state: State) => Change | null,
  ): TechniqueDefinition {
    return { technique, level, score, apply };
  }

  private createState(grid: RawGrid): State {
    const cells = Array.from({ length: 9 }, (_, row) =>
      Array.from({ length: 9 }, (_, col) => ({ value: grid[row]?.[col] ?? 0, candidates: 0 })),
    );
    const state: State = { cells, invalid: grid.length !== 9 || grid.some(row => row.length !== 9) };
    for (let row = 0; row < 9; row++) {
      for (let col = 0; col < 9; col++) {
        const value = cells[row][col].value;
        if (value < 0 || value > 9 || (value !== 0 && this.hasDuplicate(state, row, col, value))) {
          state.invalid = true;
        }
      }
    }
    this.refreshCandidates(state);
    return state;
  }

  private refreshCandidates(state: State): void {
    for (let row = 0; row < 9; row++) {
      for (let col = 0; col < 9; col++) {
        const cell = state.cells[row][col];
        if (cell.value !== 0) continue;
        let mask = FULL_MASK;
        for (const peer of this.peersOf({ row, col })) {
          const value = state.cells[peer.row][peer.col].value;
          if (value) mask &= ~this.bit(value);
        }
        if (cell.candidates !== 0) mask &= cell.candidates;
        cell.candidates = mask;
        if (mask === 0) state.invalid = true;
      }
    }
  }

  private applyFullHouse(state: State): Change | null {
    for (const unit of this.units()) {
      const empties = unit.filter(p => state.cells[p.row][p.col].value === 0);
      if (empties.length === 1) return this.place(state, empties[0], this.onlyDigit(state.cells[empties[0].row][empties[0].col].candidates));
    }
    return null;
  }

  private applyNakedSingle(state: State): Change | null {
    for (const p of this.positions()) {
      const cell = state.cells[p.row][p.col];
      if (cell.value === 0 && this.bitCount(cell.candidates) === 1) {
        return this.place(state, p, this.onlyDigit(cell.candidates));
      }
    }
    return null;
  }

  private applyHiddenSingle(state: State): Change | null {
    for (const unit of this.units()) {
      for (let digit = 1; digit <= 9; digit++) {
        const positions = this.candidatePositions(state, unit, digit);
        if (positions.length === 1) return this.place(state, positions[0], digit);
      }
    }
    return null;
  }

  private applyPointing(state: State): Change | null {
    for (const box of this.boxes()) {
      for (let digit = 1; digit <= 9; digit++) {
        const ps = this.candidatePositions(state, box, digit);
        if (ps.length < 2) continue;
        if (ps.every(p => p.row === ps[0].row)) {
          const targets = this.rows()[ps[0].row].filter(p => !box.some(b => this.same(b, p)));
          const change = this.eliminate(state, targets, this.bit(digit));
          if (change) return change;
        }
        if (ps.every(p => p.col === ps[0].col)) {
          const targets = this.cols()[ps[0].col].filter(p => !box.some(b => this.same(b, p)));
          const change = this.eliminate(state, targets, this.bit(digit));
          if (change) return change;
        }
      }
    }
    return null;
  }

  private applyClaiming(state: State): Change | null {
    for (const line of [...this.rows(), ...this.cols()]) {
      for (let digit = 1; digit <= 9; digit++) {
        const ps = this.candidatePositions(state, line, digit);
        if (ps.length < 2 || !ps.every(p => this.boxIndex(p) === this.boxIndex(ps[0]))) continue;
        const targets = this.boxes()[this.boxIndex(ps[0])].filter(p => !line.some(q => this.same(p, q)));
        const change = this.eliminate(state, targets, this.bit(digit));
        if (change) return change;
      }
    }
    return null;
  }

  private applyNakedSubset(state: State, size: number): Change | null {
    for (const unit of this.units()) {
      const eligible = unit.filter(p => {
        const count = this.bitCount(state.cells[p.row][p.col].candidates);
        return state.cells[p.row][p.col].value === 0 && count >= 2 && count <= size;
      });
      for (const group of this.combinations(eligible, size)) {
        const mask = group.reduce((m, p) => m | state.cells[p.row][p.col].candidates, 0);
        if (this.bitCount(mask) !== size) continue;
        const targets = unit.filter(p => !group.some(g => this.same(g, p)));
        const change = this.eliminate(state, targets, mask);
        if (change) return change;
      }
    }
    return null;
  }

  private applyHiddenSubset(state: State, size: number): Change | null {
    for (const unit of this.units()) {
      for (const digits of this.combinations([1, 2, 3, 4, 5, 6, 7, 8, 9], size)) {
        const mask = digits.reduce((m, d) => m | this.bit(d), 0);
        const cells = unit.filter(p => state.cells[p.row][p.col].value === 0 && (state.cells[p.row][p.col].candidates & mask) !== 0);
        if (cells.length !== size || digits.some(d => !cells.some(p => (state.cells[p.row][p.col].candidates & this.bit(d)) !== 0))) continue;
        let eliminations = 0;
        for (const p of cells) {
          const cell = state.cells[p.row][p.col];
          const next = cell.candidates & mask;
          eliminations += this.bitCount(cell.candidates) - this.bitCount(next);
          cell.candidates = next;
        }
        if (eliminations) return { placements: 0, eliminations };
      }
    }
    return null;
  }

  private applyFish(state: State, size: number): Change | null {
    const orientations = [
      { bases: this.rows(), covers: this.cols(), coordinate: (p: Pos) => p.col },
      { bases: this.cols(), covers: this.rows(), coordinate: (p: Pos) => p.row },
    ];
    for (const orientation of orientations) {
      for (let digit = 1; digit <= 9; digit++) {
        for (const indexes of this.combinations([0, 1, 2, 3, 4, 5, 6, 7, 8], size)) {
          const candidateSets = indexes.map(i => this.candidatePositions(state, orientation.bases[i], digit));
          if (candidateSets.some(ps => ps.length < 2 || ps.length > size)) continue;
          const coverIndexes = new Set(candidateSets.flat().map(orientation.coordinate));
          if (coverIndexes.size !== size) continue;
          const targets = [...coverIndexes].flatMap(i => orientation.covers[i])
            .filter(p => !indexes.some(i => orientation.bases[i].some(q => this.same(p, q))));
          const change = this.eliminate(state, targets, this.bit(digit));
          if (change) return change;
        }
      }
    }
    return null;
  }

  private applySkyscraper(state: State): Change | null {
    for (let digit = 1; digit <= 9; digit++) {
      for (const orientation of [{ lines: this.rows(), rowBased: true }, { lines: this.cols(), rowBased: false }]) {
        const lines = orientation.lines;
        const pairs = lines.map(line => this.candidatePositions(state, line, digit));
        for (let a = 0; a < 8; a++) for (let b = a + 1; b < 9; b++) {
          if (pairs[a].length !== 2 || pairs[b].length !== 2) continue;
          for (const pa of pairs[a]) for (const pb of pairs[b]) {
            if (!this.sameLineCoordinate(pa, pb, orientation.rowBased)) continue;
            const roofA = pairs[a].find(p => !this.same(p, pa));
            const roofB = pairs[b].find(p => !this.same(p, pb));
            if (!roofA || !roofB || this.sees(roofA, roofB)) continue;
            const targets = this.positions().filter(p => this.sees(p, roofA) && this.sees(p, roofB));
            const change = this.eliminate(state, targets, this.bit(digit));
            if (change) return change;
          }
        }
      }
    }
    return null;
  }

  private applyTwoStringKite(state: State): Change | null {
    for (let digit = 1; digit <= 9; digit++) {
      const rowPairs = this.rows().map(u => this.candidatePositions(state, u, digit));
      const colPairs = this.cols().map(u => this.candidatePositions(state, u, digit));
      for (const rp of rowPairs) for (const cp of colPairs) {
        if (rp.length !== 2 || cp.length !== 2) continue;
        for (const rBox of rp) for (const cBox of cp) {
          if (this.boxIndex(rBox) !== this.boxIndex(cBox) || this.same(rBox, cBox)) continue;
          const rEnd = rp.find(p => !this.same(p, rBox));
          const cEnd = cp.find(p => !this.same(p, cBox));
          if (!rEnd || !cEnd) continue;
          const target = { row: cEnd.row, col: rEnd.col };
          if (this.same(target, rEnd) || this.same(target, cEnd)) continue;
          const change = this.eliminate(state, [target], this.bit(digit));
          if (change) return change;
        }
      }
    }
    return null;
  }

  private applyXYWing(state: State): Change | null {
    const bivalue = this.positions().filter(p => state.cells[p.row][p.col].value === 0 && this.bitCount(state.cells[p.row][p.col].candidates) === 2);
    for (const pivot of bivalue) {
      const pivotMask = state.cells[pivot.row][pivot.col].candidates;
      for (const wingA of bivalue.filter(p => this.sees(pivot, p))) {
        const aMask = state.cells[wingA.row][wingA.col].candidates;
        if (this.bitCount(aMask & pivotMask) !== 1) continue;
        for (const wingB of bivalue.filter(p => this.sees(pivot, p) && !this.same(p, wingA))) {
          const bMask = state.cells[wingB.row][wingB.col].candidates;
          if (this.bitCount(bMask & pivotMask) !== 1 || (aMask & pivotMask) === (bMask & pivotMask)) continue;
          const zMask = (aMask & bMask) & ~pivotMask;
          if (this.bitCount(zMask) !== 1) continue;
          const targets = this.positions().filter(p => this.sees(p, wingA) && this.sees(p, wingB));
          const change = this.eliminate(state, targets, zMask);
          if (change) return change;
        }
      }
    }
    return null;
  }

  private applySimpleColoring(state: State): Change | null {
    for (let digit = 1; digit <= 9; digit++) {
      const graph = new Map<string, Pos[]>();
      for (const unit of this.units()) {
        const ps = this.candidatePositions(state, unit, digit);
        if (ps.length !== 2) continue;
        this.link(graph, ps[0], ps[1]);
      }
      const colors = new Map<string, number>();
      for (const startKey of graph.keys()) {
        if (colors.has(startKey)) continue;
        const component: Pos[] = [];
        const queue: Pos[] = [this.fromKey(startKey)];
        colors.set(startKey, 0);
        while (queue.length) {
          const current = queue.shift()!;
          component.push(current);
          for (const next of graph.get(this.key(current)) ?? []) {
            if (!colors.has(this.key(next))) {
              colors.set(this.key(next), 1 - (colors.get(this.key(current)) ?? 0));
              queue.push(next);
            }
          }
        }
        for (const color of [0, 1]) {
          const sameColor = component.filter(p => colors.get(this.key(p)) === color);
          if (sameColor.some((p, i) => sameColor.slice(i + 1).some(q => this.sees(p, q)))) {
            const change = this.eliminate(state, sameColor, this.bit(digit));
            if (change) return change;
          }
        }
        const targets = this.positions().filter(p =>
          state.cells[p.row][p.col].value === 0 &&
          !component.some(c => this.same(c, p)) &&
          component.some(c => colors.get(this.key(c)) === 0 && this.sees(c, p)) &&
          component.some(c => colors.get(this.key(c)) === 1 && this.sees(c, p)));
        const change = this.eliminate(state, targets, this.bit(digit));
        if (change) return change;
      }
    }
    return null;
  }

  private applyEmptyRectangle(state: State): Change | null {
    for (let digit = 1; digit <= 9; digit++) {
      for (const box of this.boxes()) {
        const ps = this.candidatePositions(state, box, digit);
        if (ps.length < 2) continue;
        for (const pivot of ps) {
          if (!ps.every(p => p.row === pivot.row || p.col === pivot.col)) continue;
          const rowArm = ps.some(p => p.row === pivot.row && p.col !== pivot.col);
          const colArm = ps.some(p => p.col === pivot.col && p.row !== pivot.row);
          if (!rowArm || !colArm) continue;
          for (const rowEnd of this.candidatePositions(state, this.rows()[pivot.row], digit)) {
            if (this.boxIndex(rowEnd) === this.boxIndex(pivot)) continue;
            const columnCandidates = this.candidatePositions(state, this.cols()[rowEnd.col], digit);
            if (columnCandidates.length !== 2) continue;
            const other = columnCandidates.find(p => p.row !== pivot.row);
            if (!other) continue;
            const target = { row: other.row, col: pivot.col };
            const change = this.eliminate(state, [target], this.bit(digit));
            if (change) return change;
          }
        }
      }
    }
    return null;
  }

  private place(state: State, p: Pos, digit: number): Change | null {
    if (!digit || state.cells[p.row][p.col].value !== 0) return null;
    state.cells[p.row][p.col].value = digit;
    state.cells[p.row][p.col].candidates = 0;
    this.refreshCandidates(state);
    return { placements: 1, eliminations: 0 };
  }

  private eliminate(state: State, positions: Pos[], mask: Mask): Change | null {
    let eliminations = 0;
    for (const p of positions) {
      const cell = state.cells[p.row][p.col];
      if (cell.value !== 0) continue;
      const removed = cell.candidates & mask;
      if (!removed) continue;
      cell.candidates &= ~mask;
      eliminations += this.bitCount(removed);
      if (cell.candidates === 0) state.invalid = true;
    }
    return eliminations ? { placements: 0, eliminations } : null;
  }

  private candidatePositions(state: State, unit: Pos[], digit: number): Pos[] {
    const bit = this.bit(digit);
    return unit.filter(p => state.cells[p.row][p.col].value === 0 && (state.cells[p.row][p.col].candidates & bit) !== 0);
  }

  private hasDuplicate(state: State, row: number, col: number, value: number): boolean {
    return this.peersOf({ row, col }).some(p => state.cells[p.row][p.col].value === value);
  }

  private isSolved(state: State): boolean {
    return state.cells.every(row => row.every(cell => cell.value !== 0));
  }

  private levelToDifficulty(level: number): Difficulty {
    return [Difficulty.Easy, Difficulty.Easy, Difficulty.Medium, Difficulty.Hard, Difficulty.Expert][level];
  }

  private positions(): Pos[] {
    return Array.from({ length: 81 }, (_, i) => ({ row: Math.floor(i / 9), col: i % 9 }));
  }

  private rows(): Pos[][] {
    return Array.from({ length: 9 }, (_, row) => Array.from({ length: 9 }, (_, col) => ({ row, col })));
  }

  private cols(): Pos[][] {
    return Array.from({ length: 9 }, (_, col) => Array.from({ length: 9 }, (_, row) => ({ row, col })));
  }

  private boxes(): Pos[][] {
    return Array.from({ length: 9 }, (_, box) => {
      const startRow = Math.floor(box / 3) * 3;
      const startCol = (box % 3) * 3;
      return Array.from({ length: 9 }, (_, i) => ({ row: startRow + Math.floor(i / 3), col: startCol + i % 3 }));
    });
  }

  private units(): Pos[][] {
    return [...this.rows(), ...this.cols(), ...this.boxes()];
  }

  private peersOf(p: Pos): Pos[] {
    return this.positions().filter(q => this.sees(p, q));
  }

  private sees(a: Pos, b: Pos): boolean {
    return !this.same(a, b) && (a.row === b.row || a.col === b.col || this.boxIndex(a) === this.boxIndex(b));
  }

  private same(a: Pos, b: Pos): boolean {
    return a.row === b.row && a.col === b.col;
  }

  private sameLineCoordinate(a: Pos, b: Pos, rows: boolean): boolean {
    return rows ? a.col === b.col : a.row === b.row;
  }

  private boxIndex(p: Pos): number {
    return Math.floor(p.row / 3) * 3 + Math.floor(p.col / 3);
  }

  private bit(digit: number): Mask {
    return 1 << (digit - 1);
  }

  private bitCount(mask: Mask): number {
    let count = 0;
    for (let value = mask; value; value >>>= 1) count += value & 1;
    return count;
  }

  private onlyDigit(mask: Mask): number {
    for (let digit = 1; digit <= 9; digit++) if (mask === this.bit(digit)) return digit;
    return 0;
  }

  private combinations<T>(values: T[], size: number): T[][] {
    const result: T[][] = [];
    const visit = (start: number, selected: T[]): void => {
      if (selected.length === size) {
        result.push(selected);
        return;
      }
      for (let i = start; i <= values.length - (size - selected.length); i++) visit(i + 1, [...selected, values[i]]);
    };
    visit(0, []);
    return result;
  }

  private key(p: Pos): string {
    return `${p.row}-${p.col}`;
  }

  private fromKey(key: string): Pos {
    const [row, col] = key.split('-').map(Number);
    return { row, col };
  }

  private link(graph: Map<string, Pos[]>, a: Pos, b: Pos): void {
    graph.set(this.key(a), [...(graph.get(this.key(a)) ?? []), b]);
    graph.set(this.key(b), [...(graph.get(this.key(b)) ?? []), a]);
  }
}
