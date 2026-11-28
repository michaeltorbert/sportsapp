import type { SeasonTurnovers, TurnoverSide } from "./team-season";

// #189 regular-season completed turnovers. At most ONE fixed optional national read per admitted rankings
// generation, only after the existing three reads, a valid regular-season games list and an explicit remaining
// quota header on that games response. Nothing here is caller-controlled or per team.
export const TURNOVERS_YEAR = 2026;
export const TURNOVERS_STATS_URL = `https://api.collegefootballdata.com/stats/season?year=${TURNOVERS_YEAR}&classification=fbs&endWeek=99`;
/** Allowlisted provider quota header, read only from the successful exact games response. Never published. */
export const CALL_LIMIT_HEADER = "X-CallLimit-Remaining";
const MAX_REMAINING = 100_000_000, MAX_COUNT = 1_000, MAX_TEAM_GAMES = 20, MAX_STAT_ROWS = 100_000;
/** A turnover read must complete within this window of the generation's own checkedAt. */
export const TURNOVERS_MAX_SPREAD_MS = 600_000;

/** Unsigned decimal only; absent, signed, fractional, exponent, padded or out-of-bound values are unknown (null). */
export function parseCallLimit(raw: unknown): number | null {
  if (typeof raw !== "string" || !/^\d{1,9}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n <= MAX_REMAINING ? n : null;
}

/**
 * Final reviewed UTC reserve. D = full UTC days remaining in the month, today included:
 * min(400,24D) production profiles + min(48,24D) preview profiles + 14 preview publication + 50 contingency + 16D
 * existing scheduled/failure envelope. November 2026 alone keeps its reviewed 550 floor. A forecast, not a quota guarantee.
 */
export function turnoverReserve(nowMs: number): number | null {
  if (!Number.isFinite(nowMs)) return null;
  const d = new Date(nowMs), year = d.getUTCFullYear(), month = d.getUTCMonth();
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate() - d.getUTCDate() + 1;
  const base = Math.min(400, 24 * days) + Math.min(48, 24 * days) + 14 + 50 + 16 * days;
  return year === 2026 && month === 10 ? Math.max(550, base) : base;
}
/** Admit only when the explicit remaining count is at least reserve + 1 (this read's own debit). */
export function turnoverQuotaAdmits(remaining: number | null, nowMs: number): boolean {
  const reserve = turnoverReserve(nowMs);
  return remaining !== null && reserve !== null && remaining >= reserve + 1;
}

export type TurnoverMember = { id: string; school: string };
type Completed = { id: number; start: number };
type Pending = { start: number; timeKnown: boolean };
export type TurnoverSchedule = Map<string, { completed: Completed[]; pending: Pending[] }>;
const obj = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const text = (v: unknown): v is string => typeof v === "string" && v.trim() === v && v.length > 0 && v.length <= 64 && !/[\u0000-\u001f\u007f]/.test(v);
const positiveId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v < 1_000_000_000_000;
const startOf = (v: unknown) => typeof v === "string" && v.length <= 40 ? Date.parse(v) : NaN;

/**
 * Every member's completed and still-advertised regular-season games from the SAME games response the scoring
 * derivation accepted. Each FBS side joins by exact numeric ID and canonical school, for completed and other games;
 * any conflicting identity or duplicate/foreign row throws (the optional read is then skipped, never guessed).
 */
export function turnoverSchedule(members: readonly TurnoverMember[], games: unknown, population = 138): TurnoverSchedule {
  if (members.length !== population || !Array.isArray(games) || !games.length || games.length > 20_000) throw new Error("games-shape");
  const byId = new Map(members.map(m => [m.id, m])), bySchool = new Map(members.map(m => [m.school, m]));
  if (byId.size !== population || bySchool.size !== population) throw new Error("membership-shape");
  const schedule: TurnoverSchedule = new Map(), seen = new Set<number>();
  for (const raw of games) {
    const g = obj(raw);
    if (!positiveId(g.id) || seen.has(g.id) || g.season !== TURNOVERS_YEAR || g.seasonType !== "regular" || typeof g.completed !== "boolean") throw new Error("game-shape");
    seen.add(g.id);
    const start = startOf(g.startDate), sides = (["home", "away"] as const).map(side => ({ id: g[`${side}Id`], team: g[`${side}Team`], classification: g[`${side}Classification`] }));
    if (positiveId(sides[0].id) && sides[0].id === sides[1].id) throw new Error("game-sides");
    for (const side of sides) {
      const member = positiveId(side.id) ? byId.get(String(side.id)) : undefined, named = typeof side.team === "string" ? bySchool.get(side.team) : undefined;
      if (member ? member.school !== side.team || side.classification !== "fbs" : named || (positiveId(side.id) && side.classification === "fbs")) throw new Error("identity-join");
      if (!member) continue;
      const row = schedule.get(member.id) ?? { completed: [], pending: [] };
      if (g.completed) row.completed.push({ id: g.id, start });
      else row.pending.push({ start, timeKnown: g.startTimeTBD === false });
      if (row.completed.length + row.pending.length > MAX_TEAM_GAMES * 2) throw new Error("team-games");
      schedule.set(member.id, row);
    }
  }
  return schedule;
}

const STAT_NAMES = ["games", "turnovers", "interceptions", "fumblesLost", "passesInterceptedOpponent", "turnoversOpponent", "interceptionsOpponent", "fumblesLostOpponent", "passesIntercepted"] as const;
type StatName = typeof STAT_NAMES[number];

/**
 * Per-member turnovers for one generation, or a thrown error for an unusable response. `acquiredAt` is the actual
 * completion of the stats read (after the games read). A team is eligible only when every one of its incomplete
 * games has a known, confirmed start strictly after that completion, every completed game started no later than it,
 * and CFBD's unique `games` equals its completed-game count. Each side needs its explicit total = interceptions thrown
 * + fumbles lost and the reciprocal national mirror of those interceptions; a failure withholds only that side.
 */
export function createTurnovers(members: readonly TurnoverMember[], schedule: TurnoverSchedule, stats: unknown, generatedAt: string, acquiredAt: string, population = 138): Record<string, SeasonTurnovers | null> {
  const generated = Date.parse(generatedAt), acquired = Date.parse(acquiredAt);
  if (members.length !== population || !Array.isArray(stats) || !stats.length || stats.length > MAX_STAT_ROWS || !Number.isFinite(generated) || !Number.isFinite(acquired)
    || new Date(generated).toISOString() !== generatedAt || new Date(acquired).toISOString() !== acquiredAt || acquired < generated || acquired - generated > TURNOVERS_MAX_SPREAD_MS) throw new Error("turnovers-shape");
  const bySchool = new Map(members.map(m => [m.school, m]));
  if (bySchool.size !== population || new Set(members.map(m => m.id)).size !== population) throw new Error("membership-shape");
  const values = new Map<string, Map<StatName, number | null>>();
  for (const raw of stats) {
    const r = obj(raw), member = typeof r.team === "string" ? bySchool.get(r.team) : undefined;
    if (!member || !STAT_NAMES.includes(r.statName as StatName)) continue;
    const name = r.statName as StatName, rows = values.get(member.id) ?? new Map<StatName, number | null>(); values.set(member.id, rows);
    const v = r.statValue;
    const valid = r.season === TURNOVERS_YEAR && typeof v === "number" && Number.isSafeInteger(v) && (name === "games" ? v > 0 && v <= MAX_TEAM_GAMES : v >= 0 && v <= MAX_COUNT);
    // Duplicate, malformed or wrong-season rows are unknown, never summed or chosen.
    rows.set(name, rows.has(name) || !valid ? null : v as number);
  }
  const result: Record<string, SeasonTurnovers | null> = {};
  for (const m of members) {
    const own = schedule.get(m.id), v = values.get(m.id);
    result[m.id] = null;
    if (!own || !v || !own.completed.length || own.completed.length > MAX_TEAM_GAMES) continue;
    if (own.completed.some(g => !Number.isFinite(g.start) || g.start > acquired)) continue;
    if (own.pending.some(p => !p.timeKnown || !Number.isFinite(p.start) || p.start <= acquired)) continue;
    if (v.get("games") !== own.completed.length) continue;
    const side = (total: StatName, interceptions: StatName, fumbles: StatName, mirror: StatName): TurnoverSide | null => {
      const t = v.get(total), i = v.get(interceptions), f = v.get(fumbles), x = v.get(mirror);
      return typeof t === "number" && typeof i === "number" && typeof f === "number" && typeof x === "number" && t === i + f && x === i ? { total: t, interceptions: i, fumblesLost: f } : null;
    };
    const giveaways = side("turnovers", "interceptions", "fumblesLost", "passesInterceptedOpponent");
    const takeaways = side("turnoversOpponent", "interceptionsOpponent", "fumblesLostOpponent", "passesIntercepted");
    if (!giveaways && !takeaways) continue;
    const gameIds = own.completed.map(g => String(g.id)).sort();
    result[m.id] = { basis: "regular-completed", year: TURNOVERS_YEAR, games: gameIds.length, gameIds, generatedAt, acquiredAt, giveaways, takeaways };
  }
  return result;
}

/**
 * Appends each member's child to an already accepted generation only while the serialized whole stays within the
 * public reader's bound; otherwise null, and the caller keeps the generation it already had.
 */
export function appendTurnovers<S extends { teams: Record<string, { rankings: object }> }>(snapshot: S, byTeam: Record<string, SeasonTurnovers | null>, maxChars: number): string | null {
  const candidate = JSON.stringify({ ...snapshot, teams: Object.fromEntries(Object.entries(snapshot.teams).map(([id, t]) => [id, { ...t, rankings: { ...t.rankings, turnovers: byTeam[id] ?? null } }])) });
  return candidate.length <= maxChars ? candidate : null;
}
