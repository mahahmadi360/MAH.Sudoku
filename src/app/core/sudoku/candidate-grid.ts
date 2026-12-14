import { RawGrid } from '../models/sudoku.model';
import { bit, FULL_MASK, Mask, PEERS, popcount } from './geometry';

/**
 * Mutable pencil-mark state used by the logical solver.
 *
 * Placing a digit removes it from every peer, so candidates are always
 * consistent with the placed values. Advanced techniques only ever remove
 * candidates, which keeps every operation monotonic and cheap.
 */
export class CandidateGrid {
  readonly values = new Uint8Array(81);
  readonly candidates = new Uint16Array(81);
  invalid = false;
  emptyCount = 81;

  static fromRaw(grid: RawGrid): CandidateGrid {
    const state = new CandidateGrid();
    state.candidates.fill(FULL_MASK);
    if (grid.length !== 9 || grid.some(row => row.length !== 9)) {
      state.invalid = true;
      return state;
    }
    for (let i = 0; i < 81; i++) {
      const value = grid[(i / 9) | 0][i % 9];
      if (!value) continue;
      if (value < 0 || value > 9 || !state.place(i, value)) {
        state.invalid = true;
        return state;
      }
    }
    return state;
  }

  clone(): CandidateGrid {
    const copy = new CandidateGrid();
    copy.values.set(this.values);
    copy.candidates.set(this.candidates);
    copy.invalid = this.invalid;
    copy.emptyCount = this.emptyCount;
    return copy;
  }

  get solved(): boolean {
    return !this.invalid && this.emptyCount === 0;
  }

  /** Places `digit` in `index`. Returns false (and marks the grid invalid) if that is impossible. */
  place(index: number, digit: number): boolean {
    const mask = bit(digit);
    if (this.values[index] !== 0 || (this.candidates[index] & mask) === 0) {
      this.invalid = true;
      return false;
    }
    this.values[index] = digit;
    this.candidates[index] = 0;
    this.emptyCount--;
    for (const peer of PEERS[index]) {
      if (this.values[peer] === 0 && (this.candidates[peer] & mask) !== 0) {
        this.candidates[peer] &= ~mask;
        if (this.candidates[peer] === 0) this.invalid = true;
      }
    }
    return !this.invalid;
  }

  /** Removes `mask` from the empty cells in `cells`; returns the number of candidates removed. */
  eliminate(cells: Iterable<number>, mask: Mask): number {
    let removed = 0;
    for (const i of cells) {
      if (this.values[i] !== 0) continue;
      const hit = this.candidates[i] & mask;
      if (!hit) continue;
      this.candidates[i] &= ~hit;
      removed += popcount(hit);
      if (this.candidates[i] === 0) this.invalid = true;
    }
    return removed;
  }

  /** Empty cells of `unit` that still hold `digit` as a candidate. */
  cellsWith(unit: readonly number[], digit: number): number[] {
    const mask = bit(digit);
    const result: number[] = [];
    for (const i of unit) {
      if (this.values[i] === 0 && (this.candidates[i] & mask) !== 0) result.push(i);
    }
    return result;
  }

  toRaw(): RawGrid {
    return Array.from({ length: 9 }, (_, r) => Array.from(this.values.subarray(r * 9, r * 9 + 9)));
  }
}
