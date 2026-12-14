/**
 * Checks the puzzle generator and the technique solver.
 *
 *   npm test                 # 25 puzzles per difficulty
 *   npm test -- 100          # 100 puzzles per difficulty
 *
 * For every generated puzzle it verifies that:
 *  - it has exactly one solution, and the givens match that solution;
 *  - the techniques of its difficulty solve it;
 *  - the techniques of the level below do not (so it really is that level).
 * It also replays every solve step against the known solution, so any
 * technique that removes a correct candidate is reported as unsound.
 */
import { Difficulty, RawGrid } from '../src/app/core/models/sudoku.model';
import { CandidateGrid } from '../src/app/core/sudoku/candidate-grid';
import { bit, PEERS } from '../src/app/core/sudoku/geometry';
import { DIFFICULTY_TIER, solveLogically } from '../src/app/core/sudoku/logical-solver';
import { DIFFICULTY_MIN_EMPTY, PuzzleGenerator, seededRandom } from '../src/app/core/sudoku/puzzle-generator';
import { TECHNIQUES } from '../src/app/core/sudoku/techniques';
import { completeNotes, findHint } from '../src/app/core/sudoku/hint';

declare const process: { argv: string[]; exit(code: number): never };

const perDifficulty = Number(process.argv[2] ?? 25);
const failures: string[] = [];
const fail = (message: string): void => {
  failures.push(message);
};

function countSolutions(cells: number[], limit = 2): number {
  let best = -1;
  let bestMask = 0;
  let bestCount = 10;
  for (let i = 0; i < 81; i++) {
    if (cells[i]) continue;
    let mask = 0x1ff;
    for (const p of PEERS[i]) if (cells[p]) mask &= ~bit(cells[p]);
    let count = 0;
    for (let m = mask; m; m &= m - 1) count++;
    if (count < bestCount) {
      best = i;
      bestMask = mask;
      bestCount = count;
      if (count <= 1) break;
    }
  }
  if (best === -1) return 1;
  let found = 0;
  for (let d = 1; d <= 9 && found < limit; d++) {
    if (!(bestMask & bit(d))) continue;
    cells[best] = d;
    found += countSolutions(cells, limit - found);
  }
  cells[best] = 0;
  return found;
}

/** Replays the solver and checks every step keeps the true digit as a candidate. */
function checkSoundness(puzzle: RawGrid, solution: RawGrid, label: string): void {
  const grid = CandidateGrid.fromRaw(puzzle);
  const truth = solution.flat();
  while (grid.emptyCount > 0 && !grid.invalid) {
    let progressed = false;
    for (const technique of TECHNIQUES) {
      const change = technique.apply(grid);
      if (!change && !grid.invalid) continue;
      for (let i = 0; i < 81; i++) {
        const ok = grid.values[i] ? grid.values[i] === truth[i] : (grid.candidates[i] & bit(truth[i])) !== 0;
        if (!ok) {
          fail(`${label}: ${technique.id} made a wrong deduction at r${Math.floor(i / 9) + 1}c${(i % 9) + 1}`);
          return;
        }
      }
      if (grid.invalid) {
        fail(`${label}: ${technique.id} reached a contradiction on a valid puzzle`);
        return;
      }
      progressed = true;
      break;
    }
    if (!progressed) return;
  }
}


/**
 * Plays a puzzle by following hints only, like a player pressing Hint and
 * doing what it says. Every hint must be correct, colour at least one cell,
 * and lead to the full solution.
 */
function checkHints(puzzle: RawGrid, solution: RawGrid, label: string): void {
  const truth = solution.flat();
  const values = puzzle.flat();
  let notes: number[][] = values.map(() => []);
  for (let step = 0; step < 2000; step++) {
    if (values.every(v => v !== 0)) return;
    // Like the app: fill in missing notes first, and they must always hold the correct digit.
    notes = completeNotes({ values, solution: truth, notes }) ?? notes;
    if (notes.some((n, i) => !values[i] && !n.includes(truth[i]))) return fail(`${label}: filled notes miss a correct digit`);
    const hint = findHint({ values, solution: truth, notes });
    if (hint.technique === 'none' || hint.technique === 'mistake') {
      fail(`${label}: hint step ${step + 1} gave "${hint.technique}"`);
      return;
    }
    let acted = false;
    for (const [key, cell] of hint.cells) {
      const [r, c] = key.split('-').map(Number);
      const i = r * 9 + c;
      if (cell.place !== null) {
        if (cell.place !== truth[i]) return fail(`${label}: ${hint.technique} hint placed a wrong digit at ${key}`);
        values[i] = cell.place;
        notes[i] = [];
        acted = true;
      } else if (cell.remove.length) {
        if (cell.remove.includes(truth[i])) return fail(`${label}: ${hint.technique} hint removed the correct digit at ${key}`);
        notes[i] = cell.candidates.filter(d => !cell.remove.includes(d));
        acted = true;
      }
    }
    if (!acted) return fail(`${label}: ${hint.technique} hint shows nothing to do`);
  }
  fail(`${label}: hints did not finish the puzzle`);
}

const generator = new PuzzleGenerator({ random: seededRandom(20261214) });
const difficulties = [Difficulty.Easy, Difficulty.Medium, Difficulty.Hard, Difficulty.Expert];

for (const difficulty of difficulties) {
  const tier = DIFFICULTY_TIER[difficulty];
  const times: number[] = [];
  const empties: number[] = [];
  const used = new Map<string, number>();

  for (let n = 0; n < perDifficulty; n++) {
    const label = `${difficulty} #${n + 1}`;
    const start = performance.now();
    const { puzzle, solution, analysis } = generator.generate(difficulty);
    times.push(performance.now() - start);

    const cells = puzzle.flat();
    empties.push(cells.filter(v => v === 0).length);
    if (cells.some((v, i) => v !== 0 && v !== solution.flat()[i])) fail(`${label}: givens do not match the solution`);
    if (countSolutions([...cells]) !== 1) fail(`${label}: puzzle does not have exactly one solution`);
    if (!solveLogically(puzzle, tier).solved) fail(`${label}: not solvable with ${difficulty} techniques`);
    if (tier > 1 && solveLogically(puzzle, tier - 1).solved) fail(`${label}: easy enough for the level below`);
    if (analysis.difficulty !== difficulty) fail(`${label}: rated ${analysis.difficulty}`);
    if (empties[n] < DIFFICULTY_MIN_EMPTY[difficulty]) fail(`${label}: only ${empties[n]} empty cells`);
    for (const step of analysis.steps) used.set(step.technique, (used.get(step.technique) ?? 0) + 1);
    checkSoundness(puzzle, solution, label);
    checkHints(puzzle, solution, label);
  }

  const avg = (values: number[]): string => (values.reduce((a, b) => a + b, 0) / values.length).toFixed(1);
  console.log(
    `${difficulty.padEnd(7)} ${perDifficulty} puzzles | avg ${avg(times)} ms, max ${Math.max(...times).toFixed(0)} ms | ` +
      `empty cells ${Math.min(...empties)}-${Math.max(...empties)} (avg ${avg(empties)})`,
  );
  console.log(`        techniques used: ${[...used.entries()].map(([t, c]) => `${t} ${c}`).join(', ')}`);
}

// Soundness on harder, minimal puzzles that exercise every technique.
const random = seededRandom(7);
const unrestricted = new PuzzleGenerator({ random, maxAttempts: 1 });
for (let n = 0; n < perDifficulty * 2; n++) {
  const { solution } = unrestricted.generate(Difficulty.Expert);
  const cells = solution.flat();
  const order = cells.map((_, i) => i).sort(() => random() - 0.5);
  for (const i of order) {
    const keep = cells[i];
    cells[i] = 0;
    if (countSolutions([...cells]) !== 1) cells[i] = keep;
  }
  const puzzle = Array.from({ length: 9 }, (_, r) => cells.slice(r * 9, r * 9 + 9));
  checkSoundness(puzzle, solution, `minimal #${n + 1}`);
}

// A wrong value is reported as a mistake before any technique.
{
  const { puzzle, solution } = generator.generate(Difficulty.Easy);
  const values = puzzle.flat();
  const truth = solution.flat();
  const empty = values.indexOf(0);
  values[empty] = (truth[empty] % 9) + 1;
  const hint = findHint({ values, solution: truth, notes: values.map(() => []) });
  if (hint.technique !== 'mistake' || !hint.cells.get(`${Math.floor(empty / 9)}-${empty % 9}`)?.wrong) {
    fail('a wrong value was not reported as a mistake');
  }
}

if (failures.length) {
  console.error(`\n${failures.length} problem(s):\n  ${failures.slice(0, 30).join('\n  ')}`);
  process.exit(1);
}
console.log('\nAll checks passed.');
