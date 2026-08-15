export enum Difficulty {
  Easy = 'easy',
  Medium = 'medium',
  Hard = 'hard',
  Expert = 'expert',
}

export const DIFFICULTY_REMOVALS: Record<Difficulty, number> = {
  [Difficulty.Easy]: 30,
  [Difficulty.Medium]: 40,
  [Difficulty.Hard]: 50,
  [Difficulty.Expert]: 56,
};

export enum SolvingTechnique {
  FullHouse = 'full-house',
  NakedSingle = 'naked-single',
  HiddenSingle = 'hidden-single',
  Pointing = 'locked-candidates-pointing',
  Claiming = 'locked-candidates-claiming',
  NakedPair = 'naked-pair',
  HiddenPair = 'hidden-pair',
  NakedTriple = 'naked-triple',
  HiddenTriple = 'hidden-triple',
  NakedQuad = 'naked-quad',
  HiddenQuad = 'hidden-quad',
  XWing = 'x-wing',
  Skyscraper = 'skyscraper',
  TwoStringKite = 'two-string-kite',
  Swordfish = 'swordfish',
  XYWing = 'xy-wing',
  SimpleColoring = 'simple-coloring',
  EmptyRectangle = 'empty-rectangle',
}

export interface SolveStep {
  technique: SolvingTechnique;
  placements: number;
  eliminations: number;
}

export interface DifficultyAnalysis {
  solved: boolean;
  difficulty: Difficulty | null;
  hardestLevel: number;
  score: number;
  steps: SolveStep[];
}

export interface CellPosition {
  row: number;
  col: number;
}

export interface Cell {
  value: number | null;
  solution: number;
  isGiven: boolean;
  row: number;
  col: number;
  notes: number[];
}

export type Board = Cell[][];
export type RawGrid = number[][];
