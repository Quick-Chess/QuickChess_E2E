/** Move sequences for the tests, as (from, to) squares, White first. */

export type Square =
  `${'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h'}${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
export type Move = readonly [from: Square, to: Square];

/**
 * Fool's mate, the fastest checkmate: 1. f3 e5 2. g4 Qh4#. Black wins in 4 half-moves.
 * In standard notation, for the move list and the replay.
 */
export const FOOLS_MATE = {
  moves: [
    ['f2', 'f3'],
    ['e7', 'e5'],
    ['g2', 'g4'],
    ['d8', 'h4'],
  ] as const satisfies readonly Move[],
  san: ['f3', 'e5', 'g4', 'Qh4#'],
} as const;

/** One quiet move each, so a draw can be offered (not allowed before the first move). */
export const OPENING = [
  ['e2', 'e4'],
  ['e7', 'e5'],
] as const satisfies readonly Move[];

/** 1. e4 f6 2. Qh5+: White's queen checks the black king along h5–e8 (f7 is empty). */
export const CHECK = [
  ['e2', 'e4'],
  ['f7', 'f6'],
  ['d1', 'h5'],
] as const satisfies readonly Move[];

/**
 * White's h-pawn walks to the 7th rank by captures: 1. h4 g5 2. hxg5 Nf6 3. gxf6 a6 4. fxe7 a5.
 * Then e7 can promote on d8 (taking the queen) or f8 (taking the bishop).
 */
export const TO_PROMOTION = [
  ['h2', 'h4'],
  ['g7', 'g5'],
  ['h4', 'g5'],
  ['g8', 'f6'],
  ['g5', 'f6'],
  ['a7', 'a6'],
  ['f6', 'e7'],
  ['a6', 'a5'],
] as const satisfies readonly Move[];

/**
 * Both knights out and back, twice: the starting position comes up a third time after Black's
 * 8th half-move, a draw by threefold repetition.
 */
export const THREEFOLD = [
  ['g1', 'f3'],
  ['g8', 'f6'],
  ['f3', 'g1'],
  ['f6', 'g8'],
  ['g1', 'f3'],
  ['g8', 'f6'],
  ['f3', 'g1'],
  ['f6', 'g8'],
] as const satisfies readonly Move[];
