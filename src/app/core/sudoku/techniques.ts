import { SolvingTechnique } from '../models/sudoku.model';
import { CandidateGrid } from './candidate-grid';
import {
  bit,
  BOXES,
  boxOf,
  colOf,
  COLS,
  combinations,
  DIGITS,
  INDEX_COMBINATIONS,
  Mask,
  PEERS,
  popcount,
  rowOf,
  ROWS,
  sees,
  singleDigit,
  UNITS,
} from './geometry';

/** A candidate (cell index + digit mask) that is part of a technique's pattern. */
export type PatternCandidate = readonly [cell: number, mask: Mask];

export interface Change {
  placements: number;
  eliminations: number;
  /** Candidates that form the pattern behind the deduction (shown by hints). */
  pattern?: PatternCandidate[];
  /** Cells (units, lines, boxes) the deduction reasons about (shown by hints). */
  area?: readonly number[];
}

export interface Technique {
  id: SolvingTechnique;
  /** 1 = easy, 2 = medium, 3 = hard, 4 = expert. */
  tier: number;
  /** Base cost added to the puzzle score each time the technique is used. */
  score: number;
  /** Applies the technique once. Mutates the grid and returns what changed, or null. */
  apply(grid: CandidateGrid): Change | null;
}

const placed = (area: readonly number[], pattern: PatternCandidate[] = []): Change => ({
  placements: 1,
  eliminations: 0,
  pattern,
  area,
});
const eliminated = (count: number, pattern: () => PatternCandidate[], area: readonly number[] = []): Change | null =>
  count ? { placements: 0, eliminations: count, pattern: pattern(), area } : null;
/** Pattern entries for `digit` in each of `cells`. */
const digitIn = (cells: Iterable<number>, digit: number): PatternCandidate[] => [...cells].map(i => [i, bit(digit)]);
const union = (...groups: (readonly number[])[]): number[] => [...new Set(groups.flat())];

// ---------------------------------------------------------------- singles

function fullHouse(g: CandidateGrid): Change | null {
  for (const unit of UNITS) {
    let empty = -1;
    let count = 0;
    for (const i of unit) {
      if (g.values[i] === 0) {
        empty = i;
        if (++count > 1) break;
      }
    }
    if (count === 1) {
      const digit = singleDigit(g.candidates[empty]);
      if (!digit) {
        g.invalid = true;
        return null;
      }
      g.place(empty, digit);
      return placed(unit);
    }
  }
  return null;
}

function nakedSingle(g: CandidateGrid): Change | null {
  for (let i = 0; i < 81; i++) {
    if (g.values[i] !== 0) continue;
    const digit = singleDigit(g.candidates[i]);
    if (digit) {
      g.place(i, digit);
      return placed([i, ...PEERS[i]]);
    }
  }
  return null;
}

function hiddenSingle(g: CandidateGrid): Change | null {
  for (const unit of UNITS) {
    let placedMask = 0;
    for (const i of unit) if (g.values[i]) placedMask |= bit(g.values[i]);
    for (const digit of DIGITS) {
      if (placedMask & bit(digit)) continue;
      const cells = g.cellsWith(unit, digit);
      if (cells.length === 0) {
        g.invalid = true;
        return null;
      }
      if (cells.length === 1) {
        g.place(cells[0], digit);
        return placed(unit);
      }
    }
  }
  return null;
}

// ------------------------------------------------------ locked candidates

function pointing(g: CandidateGrid): Change | null {
  for (let b = 0; b < 9; b++) {
    for (const digit of DIGITS) {
      const cells = g.cellsWith(BOXES[b], digit);
      if (cells.length < 2) continue;
      const r = rowOf(cells[0]);
      const c = colOf(cells[0]);
      if (cells.every(i => rowOf(i) === r)) {
        const n = g.eliminate(ROWS[r].filter(i => boxOf(i) !== b), bit(digit));
        if (n) return eliminated(n, () => digitIn(cells, digit), union(BOXES[b], ROWS[r]));
      }
      if (cells.every(i => colOf(i) === c)) {
        const n = g.eliminate(COLS[c].filter(i => boxOf(i) !== b), bit(digit));
        if (n) return eliminated(n, () => digitIn(cells, digit), union(BOXES[b], COLS[c]));
      }
    }
  }
  return null;
}

function claiming(g: CandidateGrid): Change | null {
  for (const line of [...ROWS, ...COLS]) {
    for (const digit of DIGITS) {
      const cells = g.cellsWith(line, digit);
      if (cells.length < 2) continue;
      const b = boxOf(cells[0]);
      if (!cells.every(i => boxOf(i) === b)) continue;
      const n = g.eliminate(BOXES[b].filter(i => !line.includes(i)), bit(digit));
      if (n) return eliminated(n, () => digitIn(cells, digit), union(line, BOXES[b]));
    }
  }
  return null;
}

// ---------------------------------------------------------------- subsets

function nakedSubset(size: number) {
  return (g: CandidateGrid): Change | null => {
    for (const unit of UNITS) {
      const eligible = unit.filter(i => g.values[i] === 0 && popcount(g.candidates[i]) >= 2 && popcount(g.candidates[i]) <= size);
      if (eligible.length < size) continue;
      for (const group of combinations(eligible, size)) {
        let mask = 0;
        for (const i of group) mask |= g.candidates[i];
        if (popcount(mask) !== size) continue;
        const before = group.map(i => g.candidates[i]);
        const n = g.eliminate(unit.filter(i => !group.includes(i)), mask);
        if (n) return eliminated(n, () => group.map((i, k) => [i, before[k]] as const), unit);
      }
    }
    return null;
  };
}

function hiddenSubset(size: number) {
  return (g: CandidateGrid): Change | null => {
    for (const unit of UNITS) {
      const positions = new Map<number, number[]>();
      for (const digit of DIGITS) {
        const cells = g.cellsWith(unit, digit);
        if (cells.length >= 2 && cells.length <= size) positions.set(digit, cells);
      }
      if (positions.size < size) continue;
      for (const digits of combinations([...positions.keys()], size)) {
        const cells = new Set<number>();
        for (const d of digits) for (const i of positions.get(d)!) cells.add(i);
        if (cells.size !== size) continue;
        const keep: Mask = digits.reduce((m, d) => m | bit(d), 0);
        let n = 0;
        for (const i of cells) n += g.eliminate([i], ~keep & 0x1ff);
        if (n) return eliminated(n, () => [...cells].map(i => [i, keep] as const), unit);
      }
    }
    return null;
  };
}

// ------------------------------------------------------------------- fish

function fish(size: number) {
  return (g: CandidateGrid): Change | null => {
    const orientations = [
      { bases: ROWS, covers: COLS, coordinate: colOf },
      { bases: COLS, covers: ROWS, coordinate: rowOf },
    ];
    for (const { bases, covers, coordinate } of orientations) {
      for (const digit of DIGITS) {
        const lines = bases.map(unit => g.cellsWith(unit, digit));
        for (const indexes of INDEX_COMBINATIONS[size]) {
          if (indexes.some(i => lines[i].length < 2 || lines[i].length > size)) continue;
          const coverIndexes = new Set<number>();
          for (const i of indexes) for (const cell of lines[i]) coverIndexes.add(coordinate(cell));
          if (coverIndexes.size !== size) continue;
          const baseCells = new Set(indexes.flatMap(i => bases[i]));
          const targets = [...coverIndexes].flatMap(c => covers[c]).filter(i => !baseCells.has(i));
          const n = g.eliminate(targets, bit(digit));
          if (n) {
            const baseLines = indexes.map(i => bases[i]);
            const coverLines = [...coverIndexes].map(c => covers[c]);
            return eliminated(n, () => digitIn(indexes.flatMap(i => lines[i]), digit), union(...baseLines, ...coverLines));
          }
        }
      }
    }
    return null;
  };
}

// ------------------------------------------------------ single-digit patterns

function skyscraper(g: CandidateGrid): Change | null {
  for (const digit of DIGITS) {
    for (const { lines, cross } of [
      { lines: ROWS, cross: colOf },
      { lines: COLS, cross: rowOf },
    ]) {
      const pairs = lines.map(unit => g.cellsWith(unit, digit));
      for (let a = 0; a < 8; a++) {
        if (pairs[a].length !== 2) continue;
        for (let b = a + 1; b < 9; b++) {
          if (pairs[b].length !== 2) continue;
          for (const baseA of pairs[a]) {
            for (const baseB of pairs[b]) {
              if (cross(baseA) !== cross(baseB)) continue;
              const roofA = pairs[a][0] === baseA ? pairs[a][1] : pairs[a][0];
              const roofB = pairs[b][0] === baseB ? pairs[b][1] : pairs[b][0];
              if (cross(roofA) === cross(roofB)) continue; // that is an X-Wing
              const targets = PEERS[roofA].filter(i => sees(i, roofB));
              const n = g.eliminate(targets, bit(digit));
              if (n) return eliminated(n, () => digitIn([baseA, roofA, baseB, roofB], digit), union(lines[a], lines[b]));
            }
          }
        }
      }
    }
  }
  return null;
}

function twoStringKite(g: CandidateGrid): Change | null {
  for (const digit of DIGITS) {
    const rowPairs = ROWS.map(u => g.cellsWith(u, digit)).filter(p => p.length === 2);
    const colPairs = COLS.map(u => g.cellsWith(u, digit)).filter(p => p.length === 2);
    for (const rp of rowPairs) {
      for (const cp of colPairs) {
        for (const rBox of rp) {
          for (const cBox of cp) {
            if (rBox === cBox || boxOf(rBox) !== boxOf(cBox)) continue;
            const rEnd = rp[0] === rBox ? rp[1] : rp[0];
            const cEnd = cp[0] === cBox ? cp[1] : cp[0];
            if (boxOf(rEnd) === boxOf(rBox) || boxOf(cEnd) === boxOf(cBox)) continue;
            const target = rowOf(cEnd) * 9 + colOf(rEnd);
            const n = g.eliminate([target], bit(digit));
            if (n) return eliminated(n, () => digitIn([rEnd, rBox, cBox, cEnd], digit), union(ROWS[rowOf(rBox)], COLS[colOf(cBox)]));
          }
        }
      }
    }
  }
  return null;
}

function emptyRectangle(g: CandidateGrid): Change | null {
  for (const digit of DIGITS) {
    const mask = bit(digit);
    for (let b = 0; b < 9; b++) {
      const boxCells = g.cellsWith(BOXES[b], digit);
      if (boxCells.length < 2) continue;
      const boxRows = [0, 1, 2].map(k => ((b / 3) | 0) * 3 + k);
      const boxCols = [0, 1, 2].map(k => (b % 3) * 3 + k);
      for (const r of boxRows) {
        for (const c of boxCols) {
          // Every candidate in the box must lie on row r or column c, with at least one on each arm.
          if (!boxCells.every(i => rowOf(i) === r || colOf(i) === c)) continue;
          if (!boxCells.some(i => rowOf(i) === r && colOf(i) !== c)) continue;
          if (!boxCells.some(i => colOf(i) === c && rowOf(i) !== r)) continue;

          // Strong link in a column outside the box, with one end on row r.
          for (let c2 = 0; c2 < 9; c2++) {
            if (boxCols.includes(c2)) continue;
            const link = g.cellsWith(COLS[c2], digit);
            if (link.length !== 2 || !link.some(i => rowOf(i) === r)) continue;
            const other = link.find(i => rowOf(i) !== r)!;
            if (boxRows.includes(rowOf(other))) continue;
            const n = g.eliminate([rowOf(other) * 9 + c], mask);
            if (n) return eliminated(n, () => digitIn([...boxCells, ...link], digit), union(BOXES[b], COLS[c2]));
          }

          // Strong link in a row outside the box, with one end on column c.
          for (let r2 = 0; r2 < 9; r2++) {
            if (boxRows.includes(r2)) continue;
            const link = g.cellsWith(ROWS[r2], digit);
            if (link.length !== 2 || !link.some(i => colOf(i) === c)) continue;
            const other = link.find(i => colOf(i) !== c)!;
            if (boxCols.includes(colOf(other))) continue;
            const n = g.eliminate([r * 9 + colOf(other)], mask);
            if (n) return eliminated(n, () => digitIn([...boxCells, ...link], digit), union(BOXES[b], ROWS[r2]));
          }
        }
      }
    }
  }
  return null;
}

function simpleColoring(g: CandidateGrid): Change | null {
  for (const digit of DIGITS) {
    const graph = new Map<number, number[]>();
    for (const unit of UNITS) {
      const cells = g.cellsWith(unit, digit);
      if (cells.length !== 2) continue;
      const [a, b] = cells;
      graph.set(a, [...(graph.get(a) ?? []), b]);
      graph.set(b, [...(graph.get(b) ?? []), a]);
    }

    const color = new Map<number, number>();
    for (const start of graph.keys()) {
      if (color.has(start)) continue;
      const component: number[] = [];
      const queue = [start];
      color.set(start, 0);
      while (queue.length) {
        const current = queue.shift()!;
        component.push(current);
        for (const next of graph.get(current)!) {
          if (!color.has(next)) {
            color.set(next, 1 - color.get(current)!);
            queue.push(next);
          }
        }
      }
      // Color wrap: two cells of the same color see each other, so that color is false.
      for (const shade of [0, 1]) {
        const same = component.filter(i => color.get(i) === shade);
        if (same.some((a, k) => same.slice(k + 1).some(b => sees(a, b)))) {
          const n = g.eliminate(same, bit(digit));
          if (n) return eliminated(n, () => digitIn(component, digit));
        }
      }

      // Color trap: a cell outside the chain that sees both colors cannot hold the digit.
      const targets: number[] = [];
      for (let i = 0; i < 81; i++) {
        if (g.values[i] !== 0 || color.has(i)) continue;
        let seen = 0;
        for (const c of component) if (sees(i, c)) seen |= 1 << color.get(c)!;
        if (seen === 3) targets.push(i);
      }
      const n = g.eliminate(targets, bit(digit));
      if (n) return eliminated(n, () => digitIn(component, digit));
    }
  }
  return null;
}

// ------------------------------------------------------------------ wings

function xyWing(g: CandidateGrid): Change | null {
  const bivalue: number[] = [];
  for (let i = 0; i < 81; i++) if (g.values[i] === 0 && popcount(g.candidates[i]) === 2) bivalue.push(i);
  for (const pivot of bivalue) {
    const pivotMask = g.candidates[pivot];
    const wings = bivalue.filter(i => sees(pivot, i) && popcount(g.candidates[i] & pivotMask) === 1);
    for (let a = 0; a < wings.length; a++) {
      for (let b = a + 1; b < wings.length; b++) {
        const aMask = g.candidates[wings[a]];
        const bMask = g.candidates[wings[b]];
        if ((aMask & pivotMask) === (bMask & pivotMask)) continue;
        const z = aMask & bMask & ~pivotMask;
        if (popcount(z) !== 1) continue;
        const targets = PEERS[wings[a]].filter(i => sees(i, wings[b]));
        const n = g.eliminate(targets, z);
        if (n) {
          const cells = [pivot, wings[a], wings[b]];
          return eliminated(n, () => cells.map(i => [i, g.candidates[i]] as const));
        }
      }
    }
  }
  return null;
}

/**
 * Techniques ordered from simplest to hardest. The solver always restarts from
 * the top after any progress, so the hardest tier it reports is the minimum a
 * human needs to solve the puzzle with this toolbox.
 */
export const TECHNIQUES: readonly Technique[] = [
  { id: SolvingTechnique.FullHouse, tier: 1, score: 1, apply: fullHouse },
  { id: SolvingTechnique.NakedSingle, tier: 1, score: 1, apply: nakedSingle },
  { id: SolvingTechnique.HiddenSingle, tier: 1, score: 2, apply: hiddenSingle },
  { id: SolvingTechnique.Pointing, tier: 2, score: 4, apply: pointing },
  { id: SolvingTechnique.Claiming, tier: 2, score: 4, apply: claiming },
  { id: SolvingTechnique.NakedPair, tier: 2, score: 5, apply: nakedSubset(2) },
  { id: SolvingTechnique.HiddenPair, tier: 2, score: 6, apply: hiddenSubset(2) },
  { id: SolvingTechnique.NakedTriple, tier: 2, score: 8, apply: nakedSubset(3) },
  { id: SolvingTechnique.HiddenTriple, tier: 3, score: 10, apply: hiddenSubset(3) },
  { id: SolvingTechnique.NakedQuad, tier: 3, score: 12, apply: nakedSubset(4) },
  { id: SolvingTechnique.HiddenQuad, tier: 3, score: 14, apply: hiddenSubset(4) },
  { id: SolvingTechnique.XWing, tier: 3, score: 16, apply: fish(2) },
  { id: SolvingTechnique.Skyscraper, tier: 3, score: 18, apply: skyscraper },
  { id: SolvingTechnique.TwoStringKite, tier: 3, score: 20, apply: twoStringKite },
  { id: SolvingTechnique.Swordfish, tier: 4, score: 24, apply: fish(3) },
  { id: SolvingTechnique.XYWing, tier: 4, score: 26, apply: xyWing },
  { id: SolvingTechnique.SimpleColoring, tier: 4, score: 30, apply: simpleColoring },
  { id: SolvingTechnique.EmptyRectangle, tier: 4, score: 32, apply: emptyRectangle },
];
