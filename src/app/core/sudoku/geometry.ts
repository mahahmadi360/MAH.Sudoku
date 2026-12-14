/**
 * Static board geometry for a 9x9 Sudoku, precomputed once.
 *
 * Cells are addressed by a flat index `0..80` (`row * 9 + col`).
 * Candidates are stored as 9-bit masks where bit `d - 1` means digit `d`.
 */

export type Mask = number;

export const FULL_MASK: Mask = 0x1ff;
export const DIGITS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

export const rowOf = (index: number): number => (index / 9) | 0;
export const colOf = (index: number): number => index % 9;
export const boxOf = (index: number): number => ((rowOf(index) / 3) | 0) * 3 + ((colOf(index) / 3) | 0);

export const ROWS: readonly (readonly number[])[] = Array.from({ length: 9 }, (_, r) =>
  Array.from({ length: 9 }, (_, c) => r * 9 + c),
);

export const COLS: readonly (readonly number[])[] = Array.from({ length: 9 }, (_, c) =>
  Array.from({ length: 9 }, (_, r) => r * 9 + c),
);

export const BOXES: readonly (readonly number[])[] = Array.from({ length: 9 }, (_, b) => {
  const r0 = ((b / 3) | 0) * 3;
  const c0 = (b % 3) * 3;
  return Array.from({ length: 9 }, (_, i) => (r0 + ((i / 3) | 0)) * 9 + c0 + (i % 3));
});

/** Rows, then columns, then boxes. */
export const UNITS: readonly (readonly number[])[] = [...ROWS, ...COLS, ...BOXES];

/** The 20 cells that share a row, column or box with each cell. */
export const PEERS: readonly (readonly number[])[] = Array.from({ length: 81 }, (_, i) => {
  const peers = new Set<number>([...ROWS[rowOf(i)], ...COLS[colOf(i)], ...BOXES[boxOf(i)]]);
  peers.delete(i);
  return [...peers];
});

const PEER_LOOKUP: readonly boolean[] = (() => {
  const table = new Array<boolean>(81 * 81).fill(false);
  PEERS.forEach((peers, i) => peers.forEach(p => (table[i * 81 + p] = true)));
  return table;
})();

export const sees = (a: number, b: number): boolean => PEER_LOOKUP[a * 81 + b];

export const bit = (digit: number): Mask => 1 << (digit - 1);

const POPCOUNT: readonly number[] = Array.from({ length: 512 }, (_, m) => {
  let count = 0;
  for (let v = m; v; v &= v - 1) count++;
  return count;
});

export const popcount = (mask: Mask): number => POPCOUNT[mask & FULL_MASK];

/** Digit for a single-bit mask, or 0 when the mask does not hold exactly one digit. */
export const singleDigit = (mask: Mask): number => (popcount(mask) === 1 ? 31 - Math.clz32(mask) + 1 : 0);

export const maskDigits = (mask: Mask): number[] => DIGITS.filter(d => (mask & bit(d)) !== 0);

export function combinations<T>(values: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  const picked: T[] = [];
  const visit = (start: number): void => {
    if (picked.length === size) {
      result.push([...picked]);
      return;
    }
    for (let i = start; i <= values.length - (size - picked.length); i++) {
      picked.push(values[i]);
      visit(i + 1);
      picked.pop();
    }
  };
  visit(0);
  return result;
}

/** All index combinations of 0..8 for sizes 2..4, precomputed for fish and subset searches. */
export const INDEX_COMBINATIONS: Readonly<Record<number, readonly number[][]>> = {
  2: combinations([0, 1, 2, 3, 4, 5, 6, 7, 8], 2),
  3: combinations([0, 1, 2, 3, 4, 5, 6, 7, 8], 3),
  4: combinations([0, 1, 2, 3, 4, 5, 6, 7, 8], 4),
};
