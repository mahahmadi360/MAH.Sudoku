import { SolvingTechnique } from '../models/sudoku.model';
import { CandidateGrid } from './candidate-grid';
import { bit, DIGITS, FULL_MASK, PEERS } from './geometry';
import { TECHNIQUES } from './techniques';

/** What a hint shows in one cell. */
export interface HintCell {
  /** Candidates to draw in the cell (empty cells only). */
  candidates: number[];
  /** Candidates that form the pattern: light orange. */
  pattern: number[];
  /** Digit that can be placed: green. */
  place: number | null;
  /** Candidates that must be removed: red. */
  remove: number[];
  /** The cell is part of the area the technique reasons about. */
  area: boolean;
  /** The placed value is wrong. */
  wrong: boolean;
}

export interface Hint {
  /** Technique id, or 'mistake' when a placed value is wrong, or 'none' when no step was found. */
  technique: SolvingTechnique | 'mistake' | 'none';
  /** Cells keyed by `${row}-${col}`. */
  cells: Map<string, HintCell>;
  /** Plain description of the step, e.g. "Place 5 in R3C4". */
  summary: string;
}

export interface HintInput {
  /** Current values, 0 for empty. */
  values: number[];
  /** The puzzle's solution. */
  solution: number[];
  /** The player's pencil marks per cell. */
  notes: number[][];
}

const key = (i: number): string => `${(i / 9) | 0}-${i % 9}`;
const name = (i: number): string => `R${((i / 9) | 0) + 1}C${(i % 9) + 1}`;
const digitsOf = (mask: number): number[] => DIGITS.filter(d => mask & bit(d));

function cellFor(cells: Map<string, HintCell>, i: number, candidates: number): HintCell {
  let cell = cells.get(key(i));
  if (!cell) {
    cell = { candidates: digitsOf(candidates), pattern: [], place: null, remove: [], area: false, wrong: false };
    cells.set(key(i), cell);
  }
  return cell;
}

/**
 * Builds the candidate grid a hint reasons about: the candidates left by the
 * placed values, narrowed by the player's notes. A cell's notes are only used
 * when they still hold the correct digit, so every deduction stays sound.
 */
function candidateGrid(input: HintInput): CandidateGrid {
  const grid = new CandidateGrid();
  grid.candidates.fill(FULL_MASK);
  for (let i = 0; i < 81; i++) if (input.values[i]) grid.place(i, input.values[i]);
  for (let i = 0; i < 81; i++) {
    if (grid.values[i] || input.notes[i].length === 0) continue;
    const noted = input.notes[i].reduce((m, d) => m | bit(d), 0);
    const narrowed = grid.candidates[i] & noted;
    if (narrowed & bit(input.solution[i])) grid.candidates[i] = narrowed;
  }
  return grid;
}

/** Index of the first placed value that is wrong, or -1. */
export function findMistake(values: readonly number[], solution: readonly number[]): number {
  return values.findIndex((v, i) => v !== 0 && v !== solution[i]);
}

/**
 * Notes a hint needs before it can reason: every empty cell must have notes
 * that still hold its correct digit. Returns the completed notes, or null
 * when the player's notes are already complete. Cells whose notes are fine
 * are left as the player wrote them.
 */
export function completeNotes(input: HintInput): number[][] | null {
  const grid = new CandidateGrid();
  grid.candidates.fill(FULL_MASK);
  for (let i = 0; i < 81; i++) if (input.values[i]) grid.place(i, input.values[i]);
  let changed = false;
  const notes = input.notes.map((cellNotes, i) => {
    if (input.values[i] || cellNotes.includes(input.solution[i])) return cellNotes;
    changed = true;
    return digitsOf(grid.candidates[i]);
  });
  return changed ? notes : null;
}

/** Finds the simplest next step for the current board. */
export function findHint(input: HintInput): Hint {
  const cells = new Map<string, HintCell>();

  // A wrong value makes every deduction after it meaningless, so point it out first.
  for (let i = 0; i < 81; i++) {
    const v = input.values[i];
    if (v && v !== input.solution[i]) {
      cellFor(cells, i, 0).wrong = true;
      cells.get(key(i))!.area = true;
      return { technique: 'mistake', cells, summary: `${v} in ${name(i)} is not correct. Remove it.` };
    }
  }

  const original = candidateGrid(input);
  for (const technique of TECHNIQUES) {
    // Each technique runs on a copy, so `before` and `grid` show exactly what this step changes.
    const before = original;
    const grid = original.clone();
    const change = technique.apply(grid);
    if (!change || grid.invalid) continue;

    const placedCells: number[] = [];
    const removed = new Map<number, number>();
    for (let i = 0; i < 81; i++) {
      if (!before.values[i] && grid.values[i]) placedCells.push(i);
    }
    const placedPeers = new Set(placedCells.flatMap(i => PEERS[i]));
    for (let i = 0; i < 81; i++) {
      if (grid.values[i] || placedPeers.has(i)) continue;
      const gone = before.candidates[i] & ~grid.candidates[i];
      if (gone) removed.set(i, gone);
    }
    if (!placedCells.length && !removed.size) continue;

    for (const i of change.area ?? []) {
      cellFor(cells, i, before.candidates[i]).area = true;
    }
    for (const [i, mask] of change.pattern ?? []) {
      cellFor(cells, i, before.candidates[i]).pattern.push(...digitsOf(mask & before.candidates[i]));
    }
    for (const i of placedCells) {
      const cell = cellFor(cells, i, before.candidates[i]);
      cell.place = grid.values[i];
      cell.area = true;
    }
    for (const [i, mask] of removed) {
      cellFor(cells, i, before.candidates[i]).remove.push(...digitsOf(mask));
    }

    const parts: string[] = [];
    for (const i of placedCells) parts.push(`Place ${grid.values[i]} in ${name(i)}`);
    if (removed.size) {
      const list = [...removed].map(([i, mask]) => `${digitsOf(mask).join(',')} from ${name(i)}`);
      parts.push(`Remove ${list.join('; ')}`);
    }
    return { technique: technique.id, cells, summary: `${parts.join('. ')}.` };
  }

  return { technique: 'none', cells, summary: 'No logical step found.' };
}
