/**
 * The shapes of the backend's answers (backend docs/api.md), checked on every response a test
 * reads with `expectJson` (./http.ts). A renamed, missing or retyped field fails at once, with
 * the field's path, instead of somewhere later in the test.
 *
 * Objects are open (extra fields pass): the backend may add fields without breaking the apps, so
 * it must not break these tests either. What must never be sent (ids, emails) is checked by the
 * tests themselves, where it matters.
 */
import { z } from 'zod';

const color = z.enum(['white', 'black']);
const isoDate = z.iso.datetime({ offset: true });
/** 8 characters without look-alikes (backend: game ids). */
export const GAME_ID = /^[A-Za-z0-9]{8}$/;
const gameId = z.string().regex(GAME_ID);

// ── Errors ──────────────────────────────────────────────────────────────────

/** The backend's own routes: `{ error: { code, message, details? } }`. */
export const apiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});

/** better-auth's routes (/api/auth/*): `{ code, message }`. */
export const authErrorSchema = z.object({ code: z.string(), message: z.string() });

// ── Pieces ──────────────────────────────────────────────────────────────────

export const playerSchema = z.object({ name: z.string() });
export const timeControlSchema = z.object({ initialMs: z.number(), incrementMs: z.number() });
export const botSchema = z.object({
  color,
  name: z.string(),
  level: z.number().int().nullable(),
  elo: z.number().int().nullable(),
  characterId: z.string().nullable(),
});
export const resultSchema = z.object({ winner: color.nullable(), reason: z.string() });
const statsSchema = z.object({
  played: z.number().int(),
  wins: z.number().int(),
  losses: z.number().int(),
  draws: z.number().int(),
});
export type Stats = z.infer<typeof statsSchema>;

// ── Accounts ────────────────────────────────────────────────────────────────

export const meSchema = z.object({
  user: z.object({ username: z.string(), email: z.email(), createdAt: isoDate }),
});

/** Sign-up and sign-in: `{ user }`, never the session token or the user's id (checked in the tests). */
export const authUserSchema = z.object({
  user: z.object({ username: z.string(), email: z.email() }),
});

/** A better-auth refusal with the problems per field (sign-up's VALIDATION_ERROR). */
export const authValidationErrorSchema = authErrorSchema.extend({
  code: z.literal('VALIDATION_ERROR'),
  details: z.array(z.object({ path: z.unknown(), message: z.string() })).min(1),
});

// ── Games ───────────────────────────────────────────────────────────────────

export const liveMoveSchema = z.object({
  color,
  from: z.string(),
  to: z.string(),
  san: z.string(),
  promotion: z.string().optional(),
});

/** A game in memory (POST /games, GET /games/:id for a player, game_state). */
export const gameSchema = z.object({
  gameId,
  status: z.enum(['waiting', 'active', 'finished']),
  white: playerSchema.nullable(),
  black: playerSchema.nullable(),
  timeControl: timeControlSchema,
  fen: z.string(),
  turn: color,
  moves: z.array(liveMoveSchema),
  clock: z.object({ whiteMs: z.number(), blackMs: z.number(), running: color.nullable() }),
  drawOffer: color.nullable(),
  result: resultSchema.nullable(),
  bot: botSchema.nullable(),
  takebacks: z.number().int(),
  matchmaking: z.boolean(),
  searchMsLeft: z.number().nullable(),
  hintsUsed: z.number().int(),
  hintsLeft: z.number().int().nullable(),
  assisted: z.boolean(),
  visibility: z.enum(['public', 'private']),
  spectators: z.number().int(),
  createdAt: isoDate,
  startedAt: isoDate.nullable(),
  endedAt: isoDate.nullable(),
  firstMoveMsLeft: z.number().nullable(),
  disconnectMsLeft: z.object({ white: z.number().nullable(), black: z.number().nullable() }),
});

/** A game as one of its players gets it over HTTP. */
export const playerGameSchema = gameSchema.extend({ role: z.literal('player'), yourColor: color });

/** Someone else, on a public game being played (backend #201). */
export const spectatorGameSchema = gameSchema.extend({
  role: z.literal('spectator'),
  yourColor: z.null(),
});

/** Someone else, on a waiting game: a preview, never moves or clocks (backend #201). */
export const visitorPreviewSchema = z.object({
  role: z.literal('visitor'),
  gameId,
  status: z.literal('waiting'),
  visibility: z.enum(['public', 'private']),
  creator: playerSchema,
  creatorColor: color,
  timeControl: timeControlSchema,
  canJoin: z.literal(true),
  canWatch: z.boolean(),
});

/** GET /me/game: your game in memory, or null (one at most, backend #175). */
export const currentGameSchema = z
  .object({
    gameId,
    status: z.enum(['waiting', 'active']),
    yourColor: color,
    opponent: playerSchema.nullable(),
    movesPlayed: z.number().int(),
    bot: botSchema.nullable(),
    takebacks: z.number().int(),
    /** A Play game (backend #242), not one by link. */
    matchmaking: z.boolean(),
    createdAt: isoDate,
  })
  .nullable();

/** 409 GAME_IN_PROGRESS: which game is yours. */
export const gameInProgressSchema = z.object({
  error: z.object({
    code: z.literal('GAME_IN_PROGRESS'),
    message: z.string(),
    details: z.object({ gameId, status: z.enum(['waiting', 'active', 'finished']) }),
  }),
});

// ── Saved games ─────────────────────────────────────────────────────────────

const outcome = z.enum(['win', 'loss', 'draw', 'aborted']);

export const pastGameSchema = z.object({
  gameId,
  yourColor: color,
  opponent: playerSchema,
  result: resultSchema,
  outcome,
  movesPlayed: z.number().int(),
  endedAt: isoDate,
  bot: botSchema.nullable(),
  takebacks: z.number().int(),
  assisted: z.boolean(),
  hintsUsed: z.number().int(),
  visibility: z.enum(['public', 'private']),
});

export const pastGamesPageSchema = z.object({
  games: z.array(pastGameSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
  totalPages: z.number().int(),
});

/** One saved game, to replay (backend PastGame): both sides, not `opponent`. */
export const pastGameDetailSchema = z.object({
  gameId,
  white: playerSchema,
  black: playerSchema,
  yourColor: color,
  result: resultSchema,
  outcome,
  timeControl: timeControlSchema,
  finalClock: z.object({ whiteMs: z.number(), blackMs: z.number() }),
  finalFen: z.string(),
  movesPlayed: z.number().int(),
  moves: z.array(liveMoveSchema.extend({ clockMsLeft: z.number() })),
  rematchOf: z.string().nullable(),
  bot: botSchema.nullable(),
  takebacks: z.number().int(),
  assisted: z.boolean(),
  hintsUsed: z.number().int(),
  hintPlies: z.array(z.number().int()),
  visibility: z.enum(['public', 'private']),
  createdAt: isoDate,
  startedAt: isoDate,
  endedAt: isoDate,
});

export const statsResponseSchema = statsSchema;

// ── Public games and profiles (backend #202) ────────────────────────────────

const publicSideSchema = z.object({ name: z.string(), profile: z.string().nullable() }).nullable();

export const publicGameSchema = z.object({
  gameId,
  visibility: z.enum(['public', 'private']),
  white: publicSideSchema,
  black: publicSideSchema,
  result: resultSchema.nullable(),
  timeControl: timeControlSchema,
  finalFen: z.string(),
  movesPlayed: z.number().int(),
  moves: z.array(z.object({ san: z.string() })),
  bot: botSchema.nullable(),
  assisted: z.boolean(),
  takebacks: z.number().int(),
  hintsUsed: z.number().int(),
  youPlayed: z.boolean(),
  startedAt: isoDate.nullable(),
  endedAt: isoDate,
});

export const profileSchema = z.object({
  username: z.string(),
  joinedAt: isoDate,
  stats: z.object({ human: statsSchema, bot: statsSchema }),
});

export const profileGamesSchema = z.object({
  games: z.array(
    z.object({
      gameId,
      color,
      opponent: z.object({ name: z.string(), profile: z.string().nullable() }).nullable(),
      bot: botSchema.nullable(),
      result: resultSchema.nullable(),
      outcome,
      timeControl: timeControlSchema,
      movesPlayed: z.number().int(),
      assisted: z.boolean(),
      endedAt: isoDate,
    }),
  ),
  nextCursor: z.string().nullable(),
});

// ── The Spectate list (backend #243) ────────────────────────────────────────

export const spectateListSchema = z.object({
  games: z.array(
    z.object({
      gameId,
      status: z.enum(['waiting', 'active']),
      white: playerSchema.nullable(),
      black: playerSchema.nullable(),
      bot: botSchema.nullable(),
      timeControl: timeControlSchema,
      moves: z.number().int(),
      spectators: z.number().int(),
      createdAt: isoDate,
      startedAt: isoDate.nullable(),
    }),
  ),
});

// ── Bots (backend #62) ──────────────────────────────────────────────────────

export const botCatalogueSchema = z.object({
  enabled: z.boolean(),
  engine: z.object({ name: z.string() }).nullable(),
  characters: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      level: z.number().int().nullable(),
      approxElo: z.number().int().nullable(),
      style: z.enum(['balanced', 'aggressive', 'solid', 'tactical', 'positional']),
      tagline: z.string(),
      bio: z.string(),
      avatarKey: z.string(),
    }),
  ),
  levels: z.array(
    z.object({
      level: z.number().int(),
      name: z.string(),
      approxElo: z.number().int().nullable(),
      description: z.string(),
    }),
  ),
  custom: z
    .object({
      eloMin: z.number().int(),
      eloMax: z.number().int(),
      thinkMsMin: z.number().int(),
      thinkMsMax: z.number().int(),
      thinkMsDefault: z.number().int(),
    })
    .nullable(),
  timeControls: z.array(timeControlSchema),
  hintsPerGame: z.number().int(),
});

// ── Platform ────────────────────────────────────────────────────────────────

export const healthSchema = z.object({ status: z.literal('ok'), uptimeSeconds: z.number() });
export const readySchema = z.object({ status: z.literal('ready') });
export const appVersionSchema = z.object({
  android: z.object({ minVersion: z.string().nullable(), latestUrl: z.string() }),
});

export const insightsSummarySchema = z.object({
  players: z.object({
    online: z.number().int(),
    inGames: z.number().int(),
    accounts: z.object({ total: z.number().int() }),
  }),
  games: z.object({ live: z.number().int(), waiting: z.number().int() }),
  server: z.object({ version: z.string(), uptimeSeconds: z.number() }),
  apps: z.object({ androidVersions: z.array(z.unknown()) }),
});

export const insightsTrendsSchema = z.object({
  activity: z.array(
    z.object({
      start: z.number().int(),
      games: z.number().int(),
      signups: z.number().int(),
      activePlayers: z.number().int(),
    }),
  ),
  previous: z.object({ games: z.number().int(), signups: z.number().int() }),
  gamesByHour: z.object({ from: z.unknown(), counts: z.array(z.unknown()) }),
});
