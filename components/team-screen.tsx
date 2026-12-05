"use client";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, CloudOff, RefreshCw, Signal, Tv } from "lucide-react";
import { dukeHidden, type DukePreferences } from "@/lib/duke-visibility";
import { protectedAggregates, RANKING_ROWS, seasonEntries, turnoverDeadline, turnoverGate, type ConversionCounts, type RankingKey, type RankingMetric, TEAM_LEADER_ROWS, TEAM_STAT_ROWS, type ScheduleEntry, type ScheduleSection, type TeamSeason, type TeamSeasonTeam } from "@/lib/team-season";
// Relative, like the page's own import, so page tests bundle the real game screen helpers.
import { gameDay } from "./game-screen";
import { leadersHref } from "@/lib/leaders-browser";
import { DEFENSE_FAMILIES, teamDefenseGate, type DefenseFamily, type TeamDefense } from "@/lib/team-defense";
import type { Game } from "@/lib/football";
import { DEFENSE_SOURCE_CUE } from "@/lib/player-season";

// A season crosses daylight and standard time, so every kickoff is converted on its own date to Eastern
// time, the basis the cue names. Days already use the game's Eastern date (gameDay).
let kickoffFormat: Intl.DateTimeFormat | undefined;
function easternTime(date: string) {
  if (!Number.isFinite(Date.parse(date))) return "Time TBD";
  kickoffFormat ??= new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  return kickoffFormat.format(new Date(date));
}
let checkedFormat: Intl.DateTimeFormat | undefined;
function checkedTime(iso: string) {
  checkedFormat ??= new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  return `${checkedFormat.format(new Date(iso))} ET`;
}
function recordWords(record: string) {
  const [wins, losses, ties] = record.split("-");
  return `${wins} ${wins === "1" ? "win" : "wins"}, ${losses} ${losses === "1" ? "loss" : "losses"}${ties ? `, ${ties} ${ties === "1" ? "tie" : "ties"}` : ""}`;
}
const plainClick = (event: MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

function TeamLogo({ team }: { team: TeamSeasonTeam }) {
  const [failed, setFailed] = useState(false);
  // Real logos keep the light tile the game screen uses; the fallback is the abbreviation.
  return <span className={`mh-logo team-logo-tile ${team.logo && !failed ? "has-image" : ""}`} aria-hidden="true">{team.logo && !failed ? <img src={team.logo} width="40" height="40" alt="" onError={() => setFailed(true)} /> : <span>{(team.abbreviation || team.shortName).slice(0, 4)}</span>}</span>;
}
function Value({ value }: { value: string | null }) {
  return value === null ? <span className="stat-missing" aria-label="Unavailable">—</span> : <>{value}</>;
}
function Notice({ title, children, warning = false, action }: { title: string; children: ReactNode; warning?: boolean; action?: ReactNode }) {
  return <div className={`stats-notice ${warning ? "warning" : ""}`}><strong>{title}</strong><p>{children}</p>{action}</div>;
}

// One schedule game. A game hidden by the Duke settings shows only its date: no opponent, status,
// score, result or link, visibly or to assistive technology.
function Row({ entry, team, hidden, next, href, onOpen }: { entry: ScheduleEntry; team: string; hidden: boolean; next: boolean; href: string; onOpen: () => void }) {
  const game = entry.game, day = gameDay(game.date) ?? "Date not announced";
  if (hidden) return <li className="sched-item"><div className="sched-row is-hidden"><span className="s-when"><span className="s-date">{day}</span></span><span className="s-opp">Duke game hidden by your settings</span><span className="s-out"><span className="s-muted">Hidden</span></span></div></li>;
  const self = game.teams.find(t => t.id === team)!, other = game.teams.find(t => t.id !== team)!;
  const home = game.teams[1].id === team;
  const where = game.neutralSite === true ? "vs" : home ? "vs" : "at";
  const whereWords = game.neutralSite === true ? "versus" : home ? "home versus" : "at";
  const scored = game.started && self.score !== null && other.score !== null;
  let when: string, out: ReactNode = null, spoken = "";
  if (game.state === "final" && scored) {
    const [letter, kind, word] = self.score! > other.score! ? ["W", "w", "Won"] : self.score! < other.score! ? ["L", "l", "Lost"] : ["T", "t", "Tied"];
    when = game.status;
    out = <span className={`s-res ${kind}`} aria-hidden="true"><b>{letter}</b> {self.score}–{other.score}</span>;
    spoken = `${word} ${self.score} to ${other.score}`;
  } else if ((game.state === "live" || game.state === "delayed") && game.started) {
    when = game.status;
    out = scored ? <span className={`s-live ${game.state}`} aria-hidden="true">{game.state === "live" && <span className="live-dot" />}{self.score}–{other.score}</span> : null;
    spoken = scored ? `${game.state === "live" ? "In progress" : "Paused"}, ${self.score} to ${other.score}` : "";
  } else if (game.state === "upcoming") {
    when = game.timeValid ? easternTime(game.date) : "Time TBD";
    out = <>{next && <span className="s-next">Next</span>}{game.broadcast && <span className="s-tv"><Tv size={14} aria-hidden="true" /><span className="sr-only">on </span>{game.broadcast}</span>}</>;
  } else when = game.status;
  const special = game.state === "other" || game.state === "delayed";
  return <li className="sched-item"><a className="sched-row" href={href} data-focus-key={`sched-${game.id}`} onClick={event => { if (!plainClick(event)) return; event.preventDefault(); onOpen(); }}>
    <span className="s-when"><span className="s-date">{day}</span><span className={`s-time ${special ? "s-status" : ""}`}><span className="sr-only">, </span>{when}</span></span>
    <span className="s-opp"><span className="s-ha" aria-hidden="true">{where}</span><span className="sr-only">, {whereWords} </span><span className="s-tile" aria-hidden="true">{(other.abbreviation || entry.opponent.name).slice(0, 4)}</span><span className="s-name">{entry.opponent.name}{game.neutralSite === true && <small>Neutral site</small>}</span></span>
    <span className="s-out">{spoken && <span className="sr-only">, {spoken}</span>}{out}</span>
    <ChevronRight className="s-chev" size={16} aria-hidden="true" />
  </a></li>;
}
function Section({ title, section, team, prefs, nextId, gameHref, onOpenGame, onRetry, pending }: { title: string; section: ScheduleSection; team: string; prefs: DukePreferences | null; nextId: string | undefined; gameHref: (id: string) => string; onOpenGame: (id: string) => void; onRetry: () => void; pending: boolean }) {
  const lower = title.toLowerCase();
  if (section.status === "unavailable") return <><h3 className="group-title"><span>{title}</span></h3><Notice title={`${title} games couldn’t be loaded`} warning action={<button type="button" data-focus-key={`retry-${lower}`} onClick={onRetry} disabled={pending}><RefreshCw size={13} aria-hidden="true" />{pending ? "Retrying…" : "Retry"}</button>}>The rest of this page is still available.</Notice></>;
  const list = section.entries;
  return <>
    <h3 className="group-title"><span>{title}</span>{list.length > 0 && <span className="count">{list.length} {list.length === 1 ? "game" : "games"}</span>}</h3>
    {list.length ? <ol className="sched">{list.map(entry => <Row key={entry.game.id} entry={entry} team={team} hidden={dukeHidden(entry.game, prefs)} next={entry.game.id === nextId} href={gameHref(entry.game.id)} onOpen={() => onOpenGame(entry.game.id)} />)}</ol>
      : <p className="sched-empty">No {lower} games are listed yet.</p>}
  </>;
}

/** Compact pointer to the most useful already-published schedule row; never supplies new game data. */
function TeamGamePeek({ season, teamId, prefs }: { season: TeamSeason; teamId: string; prefs: DukePreferences | null }) {
  const dateOrder = (a: ScheduleEntry, b: ScheduleEntry) => Date.parse(a.game.date) - Date.parse(b.game.date);
  const allEntries = seasonEntries(season).slice().sort(dateOrder);
  const visibleEntries = allEntries.filter(entry => !dukeHidden(entry.game, prefs));
  const allUpcoming = allEntries.filter(entry => entry.game.state === "upcoming");
  const visibleUpcoming = visibleEntries.filter(entry => entry.game.state === "upcoming");
  const allFinals = allEntries.filter(entry => entry.game.state === "final" && entry.game.started
    && entry.game.teams.every(team => team.score !== null));
  const visibleFinals = visibleEntries.filter(entry => entry.game.state === "final" && entry.game.started
    && entry.game.teams.every(team => team.score !== null));
  const upcoming = visibleUpcoming[0];
  const live = visibleEntries.find(entry => ["live", "delayed"].includes(entry.game.state) && entry.game.started);
  const final = visibleFinals.at(-1);
  const entry = upcoming ?? live ?? final;
  if (!entry) return null;
  const fullScheduleKnown = season.regular.status === "complete" && season.postseason.status === "complete";
  const game = entry.game, self = game.teams.find(t => t.id === teamId), other = game.teams.find(t => t.id !== teamId);
  if (!self || !other) return null;
  const when = gameDay(game.date) ?? "Date not announced";
  const liveNow = entry === live;
  const isUpcoming = entry === upcoming;
  const isFinal = entry === final;
  const where = game.neutralSite === true ? "Neutral site · vs" : game.teams[1].id === teamId ? "vs" : "at";
  const time = isUpcoming ? (game.timeValid ? easternTime(game.date) + " ET" : "Kickoff TBD") : null;
  const score = game.started && self.score !== null && other.score !== null ? `${self.score}–${other.score}` : null;
  const outcome = isFinal && self.score !== null && other.score !== null
    ? self.score > other.score ? "Won" : self.score < other.score ? "Lost" : "Tied" : null;
  const label = liveNow ? (game.state === "delayed" ? "Paused" : "In progress")
    : isUpcoming ? (fullScheduleKnown && allUpcoming[0]?.game.id === game.id ? "Next game" : "Upcoming game")
      : isFinal ? (fullScheduleKnown && allFinals.at(-1)?.game.id === game.id ? "Latest result" : "Recent result") : null;
  return <div className="team-game-peek">
    <span className="team-game-peek-label">{label}</span><span className="team-game-peek-main">{entry.opponent.name}</span>
    <span className="team-game-peek-detail">{where} · {when}{time && ` · ${time}`}{score && <> · <b>{outcome} {score}</b></>}{(season.regular.status !== "complete" || season.postseason.status !== "complete") && " · Partial schedule"}</span>
  </div>;
}

function RankingValue({ metric, side }: { metric: RankingMetric | null; side: string }) {
  return <div className="rank-cell"><span>{side}</span>{metric ? <><b>{(metric.total / metric.games).toFixed(1)}</b><small>{metric.rank === null ? "National rank unavailable" : `${metric.tied ? "Tied " : ""}${metric.rank} of ${metric.population}`}</small></> : <small>Value unavailable</small>}</div>;
}
function DetailValue({ side, value, extra }: { side: string; value: string | null; extra?: string }) {
  return <div className="rank-cell"><span>{side}</span><b><Value value={value} /></b>{extra && <small>{extra}</small>}</div>;
}
function ConversionValue({ side, row }: { side: string; row: ConversionCounts | null }) {
  return <DetailValue side={side} value={row && row.attempted > 0 ? `${(row.converted / row.attempted * 100).toFixed(1)}%` : null} extra={row ? `${row.converted} of ${row.attempted} converted` : undefined} />;
}
function PenaltyValue({ side, value }: { side: string; value: { count: number; yards: number } | null }) {
  return <div className="rank-cell"><span>{side}</span>{value ? <><b>{value.count} {value.count === 1 ? "penalty" : "penalties"}</b><small>{value.yards} {value.yards === 1 ? "yard" : "yards"}</small></> : <b><Value value={null} /></b>}</div>;
}
function FieldGoalValue({ side, value }: { side: string; value: { made: number; attempted: number } | null }) {
  const percentage = value && value.attempted > 0 ? `${(value.made / value.attempted * 100).toFixed(1)}%` : null;
  return <div className="rank-cell"><span>{side}</span>{value ? <><b><Value value={percentage} /></b><small>{value.made} of {value.attempted} made</small></> : <b><Value value={null} /></b>}</div>;
}
function PuntValue({ side, value }: { side: string; value: { punts: number; yards: number } | null }) {
  const average = value && value.punts > 0 ? (value.yards / value.punts).toFixed(1) : null;
  return <div className="rank-cell"><span>{side}</span><b><Value value={average} /></b>{value && <small>{value.punts} {value.punts === 1 ? "punt" : "punts"}</small>}</div>;
}
function TeamDetails({ season }: { season: TeamSeason }) {
  const details = season.details;
  const count = (value: number | null) => value === null ? null : String(value);
  const missing = details && [details.interceptionsMade, details.interceptionsThrown, details.sacksMade, details.sacksAllowed, details.thirdDown.offense, details.thirdDown.allowed, details.fourthDown.offense, details.fourthDown.allowed, details.penalties.team, details.penalties.opponents, details.fieldGoals.team, details.fieldGoals.opponents, details.firstDowns.offense, details.firstDowns.allowed, details.punting.team, details.punting.opponents].some(value => value === null);
  return <section className="team-block team-season-detail" aria-labelledby="team-detail-h"><h2 id="team-detail-h">Season detail</h2>
    {!details ? <div className="rank-state"><strong>Season detail unavailable</strong><p>It couldn’t be loaded. The rest of this page is still available.</p></div> : <>
      <p className="rank-basis">{details.year} regular season<br />Interceptions, sacks, first downs and penalties are season totals.</p>
      <dl className="rank-list">
        <div className="rank-row"><dt>Interceptions</dt><dd><DetailValue side="Made" value={count(details.interceptionsMade)} /><DetailValue side="Thrown" value={count(details.interceptionsThrown)} /></dd></div>
        <div className="rank-row"><dt>Sacks</dt><dd><DetailValue side="Made" value={count(details.sacksMade)} /><DetailValue side="Allowed" value={count(details.sacksAllowed)} /></dd></div>
        <div className="rank-row"><dt>Third-down conversions</dt><dd><ConversionValue side="Offense" row={details.thirdDown.offense} /><ConversionValue side="Defense allowed" row={details.thirdDown.allowed} /></dd></div>
        <div className="rank-row"><dt>Fourth-down conversions</dt><dd><ConversionValue side="Offense" row={details.fourthDown.offense} /><ConversionValue side="Defense allowed" row={details.fourthDown.allowed} /></dd></div>
        <div className="rank-row"><dt>Penalties</dt><dd><PenaltyValue side="Team" value={details.penalties.team} /><PenaltyValue side="Opponents" value={details.penalties.opponents} /></dd></div>
        <div className="rank-row"><dt>Field goals</dt><dd><FieldGoalValue side="Team" value={details.fieldGoals.team} /><FieldGoalValue side="Opponents" value={details.fieldGoals.opponents} /></dd></div>
        <div className="rank-row"><dt>First downs</dt><dd><DetailValue side="Offense" value={count(details.firstDowns.offense)} /><DetailValue side="Defense allowed" value={count(details.firstDowns.allowed)} /></dd></div>
        <div className="rank-row"><dt>Gross punting (yards per punt)</dt><dd><PuntValue side="Team" value={details.punting.team} /><PuntValue side="Opponents" value={details.punting.opponents} /></dd></div>
      </dl>
      <p className="rank-note">Defense allowed shows opponents’ first downs and third- and fourth-down conversions. Gross punting excludes return adjustments.{missing && " — means a value is unavailable."}{[details.thirdDown.offense, details.thirdDown.allowed, details.fourthDown.offense, details.fourthDown.allowed].some(row => row?.attempted === 0) && " No conversion percentage is shown without an attempt."}{[details.fieldGoals.team, details.fieldGoals.opponents].some(row => row?.attempted === 0) && " No field goal percentage is shown without an attempt."}{[details.punting.team, details.punting.opponents].some(row => row?.punts === 0) && " No punting average is shown without a punt."}</p>
      <p className="team-fresh">Statistics checked {checkedTime(details.checkedAt)}. Source update time unknown.</p>
    </>}
  </section>;
}
/**
 * #189 the wall clock for already displayed turnovers. It is re-read at the gate's next deadline (a kickoff,
 * staleness, expiry or schedule age), when the page becomes visible again and on reconnect. No network request.
 */
function useTurnoverClock(deadline: (now: number) => number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const refresh = () => { if (document.visibilityState !== "hidden") setNow(Date.now()); };
    document.addEventListener("visibilitychange", refresh); window.addEventListener("online", refresh);
    return () => { document.removeEventListener("visibilitychange", refresh); window.removeEventListener("online", refresh); };
  }, []);
  const next = deadline(now);
  useEffect(() => {
    if (next === null) return;
    // Browsers clamp longer delays; the gate is simply re-read then.
    const timer = setTimeout(() => setNow(Date.now()), Math.min(2_000_000_000, Math.max(0, next - Date.now())));
    return () => clearTimeout(timer);
  }, [next, now]);
  return now;
}
/** Rendered only inside the existing aggregates gate (Duke protection and complete schedules). */
function TeamTurnovers({ season, rawSeason }: { season: TeamSeason; rawSeason?: TeamSeason | null }) {
  const turnovers = season.rankings?.turnovers ?? null, schedules = [season, rawSeason];
  const now = useTurnoverClock(at => turnoverDeadline(turnovers, schedules, at));
  const gate = turnoverGate(turnovers, schedules, now);
  return <section className="team-block team-turnovers" aria-labelledby="team-turnovers-h"><h2 id="team-turnovers-h">Turnovers</h2>
    {!gate.shown || !turnovers ? <div className="rank-state">
      <strong>{gate.shown === false && gate.reason === "active" ? "Turnovers paused" : "Turnovers unavailable"}</strong>
      <p>{gate.shown === false && gate.reason === "active" ? "A regular-season game is due, in progress or has an unconfirmed time. Totals return once a later check covers every final."
        : gate.shown === false && gate.reason === "schedule" ? "They don’t yet match this team’s checked regular-season finals. The rest of this page is still available."
        : "They couldn’t be loaded. The rest of this page is still available."}</p>
    </div> : <>
      <p className="rank-basis">{turnovers.year} regular season · {turnovers.games} completed {turnovers.games === 1 ? "game" : "games"}{gate.through && gameDay(gate.through) && <><br />Through {gameDay(gate.through)}</>}</p>
      {gate.stale && <p className="rank-note">Refresh delayed — showing the last checked data.</p>}
      {/* Totals only: the validated breakdown stays in the API, so CFBD interception counts never sit beside ESPN's Season detail row. */}
      <dl className="rank-list">
        <div className="rank-row"><dt className="sr-only">Totals</dt><dd><DetailValue side="Giveaways" value={turnovers.giveaways ? String(turnovers.giveaways.total) : null} /><DetailValue side="Takeaways" value={turnovers.takeaways ? String(turnovers.takeaways.total) : null} /></dd></div>
      </dl>
      <p className="rank-note">Giveaways: interceptions thrown plus fumbles lost. Takeaways: opponents’ interceptions thrown plus fumbles lost.{(!turnovers.giveaways || !turnovers.takeaways) && " — means a value is unavailable: it couldn’t be confirmed by CFBD’s matching opponent totals."}</p>
      <p className="team-fresh">Turnovers checked {checkedTime(turnovers.acquiredAt)} from CollegeFootballData. Source update time unknown.</p>
    </>}
  </section>;
}
function TeamRankings({ season }: { season: TeamSeason }) {
  const rankings = season.rankings;
  // #189: scoring has its own completed-games denominator; when it is unavailable the yardage rows stay as they are.
  const scoring = rankings?.scoring ?? null;
  return <section className="team-block team-rankings" aria-labelledby="team-rankings-h"><h2 id="team-rankings-h">FBS statistical rankings</h2>
    {!rankings ? <div className="rank-state"><strong>Rankings unavailable</strong><p>They couldn’t be loaded. The rest of this page is still available.</p></div> : <>
      <p className="rank-basis">{rankings.year} season · per-game averages<br />{rankings.games === null ? "Yardage: games reported unavailable" : `Yardage: ${rankings.games} games reported by CFBD for ${season.team.shortName}`}<br />{scoring ? `Scoring: ${scoring.games} completed regular-season ${scoring.games === 1 ? "game" : "games"}` : "Scoring: completed games unavailable"}</p>
      {rankings.stale && <p className="rank-note">Refresh delayed — showing the last checked data.</p>}
      <dl className="rank-list">{RANKING_ROWS.map(([key, label]) => <div className="rank-row" key={key}><dt>{label}</dt><dd><RankingValue metric={rankings.metrics[key]} side="Offense" /><RankingValue metric={rankings.metrics[`${key}Opponent` as RankingKey]} side="Defense · allowed" /></dd></div>)}
        <div className="rank-row"><dt>Scoring (points per game)</dt><dd><RankingValue metric={scoring?.offense ?? null} side="Offense" /><RankingValue metric={scoring?.defense ?? null} side="Defense · allowed" /></dd></div></dl>
      {[...Object.values(rankings.metrics), ...(scoring ? [scoring.offense, scoring.defense] : [])].some(metric => !metric || metric.rank === null) && <p className="rank-note">Some statistics are incomplete. National ranks are shown only when all {rankings.population} FBS teams have data for that statistic.</p>}
      <p className="rank-note">Higher offense values and lower allowed values rank first.</p>
      <details className="rank-explainer"><summary>How these rankings work</summary><p>Saturday Signal calculates statistical ranks among {rankings.population} FBS teams. Yardage uses CFBD’s {rankings.year} season totals divided by each team’s reported games. Scoring uses the points each team scored and allowed in its completed {rankings.year} regular-season games reported by CFBD, including games against FCS opponents, divided by those games. Equal unrounded averages share a rank; the next rank skips tied places. These are statistical ranks, not poll rankings.</p><p>CFBD’s game coverage and net passing definition may differ from the ESPN regular-season averages above. No regular-season or postseason-only scope is claimed for the yardage rows.</p></details>
      <p className="team-fresh">Rankings checked {checkedTime(rankings.checkedAt)}. Source update time unknown.</p>
    </>}
  </section>;
}

/** `board`: current scoreboard games; matching copies can only add protection to the raw pack gate (PV1-01). */
export type TeamDefenseProp = { value: TeamDefense | null; board?: readonly Game[]; pending: boolean; failed: boolean; onRetry: () => void };
type PlayerLinkFactory = (id: string, year: number) => { href: string; open: () => void };
const defenseValue = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
const DEFENSE_UNITS = { tackles: ["total tackle", "total tackles"], sacks: ["sack", "sacks"], interceptions: ["interception made", "interceptions made"] } as const;
/** #181 Defensive leaders: rendered only when BOTH the base aggregates gate (caller) and this pack
 *  generation's own contribution gate pass. Protected states render no names, values, ties, counts,
 *  links or times, in the DOM or for assistive technology. Every tied leader is an ordinary link. */
function DefenseLeaders({ teamId, shortName, year, defense, prefs, online, playerLink }: { teamId: string; shortName: string; year: number; defense: TeamDefenseProp; prefs: DukePreferences | null; online: boolean; playerLink?: PlayerLinkFactory }) {
  const d = defense.value && defense.value.team.id === teamId && defense.value.year === year ? defense.value : null;
  // Own class names (same visual rules as the yard rows) so the existing yard-leader markup is untouched.
  const heading = <div className="team-defense-heading"><h2 id="team-defense-h">Defensive leaders</h2><p>Regular season</p></div>;
  // CI-F3: both defense Retry buttons share this markup. The label cell always reserves the width of the longer
  // "Retrying…" (an aria-hidden, visibility-hidden sizer in the same grid cell), so Retry ↔ Retrying… never
  // changes the button's width and so never re-wraps the status row. The accessible name stays exactly the visible word.
  const retryButton = <button type="button" className="notice-button" data-focus-key="defense-retry" onClick={defense.onRetry} disabled={defense.pending || !online}><span className="team-defense-retry-label"><span>{defense.pending ? "Retrying…" : "Retry"}</span><span aria-hidden="true">Retrying…</span></span></button>;
  const status = (text: string, retry = false) => <section className="team-block team-defense" aria-labelledby="team-defense-h">{heading}
    <div className="team-defense-status" role="status"><p>{text}</p>{retry && retryButton}</div></section>;
  // A known failure outranks loading: its status (with Retry disabled as "Retrying…" while a reload is pending)
  // keeps the same layout across Back/re-enable, so restored scroll positions below this section don't move.
  if (!d) return defense.failed ? status("Defensive leaders couldn’t be loaded.", true) : defense.pending ? status("Loading defensive leaders…") : null;
  const gate = teamDefenseGate(d, prefs, defense.board);
  if (!gate.shown) return status(gate.reason === "checking" ? "Checking your Duke settings…" : gate.reason === "hidden" ? "Defensive leaders are hidden: they include a Duke game your settings are hiding." : "Defensive leaders aren’t shown yet: part of this schedule couldn’t be loaded.");
  if (d.capability === "pending") return status("Defensive leaders aren’t loaded yet. They’ll appear after this season’s statistics next refresh.");
  if (d.capability !== "available" || !d.families) return status("Defensive leaders couldn’t be loaded.", true);
  const link = (id: string, name: string) => { const l = playerLink?.(id, year); return l ? <a href={l.href} data-focus-key={`player-${id}-${teamId}`} onClick={event => { if (plainClick(event)) { event.preventDefault(); l.open(); } }}>{name}</a> : name; };
  const row = (key: keyof typeof DEFENSE_UNITS, label: string, f: DefenseFamily) => {
    if (f.state !== "leaders") return <div className="team-defense-row" key={key}><dt><span className="team-defense-category">{label}</span><span className="team-defense-name team-defense-missing">{f.state === "none-positive" ? "No positive total supplied" : f.state === "not-supplied" ? "Not supplied" : "Leader unavailable"}</span></dt><dd /></div>;
    const tied = f.leaders.length > 1, unit = DEFENSE_UNITS[key][f.value === 1 ? 0 : 1], solo = !tied ? f.leaders[0].solo : undefined;
    return <div className="team-defense-row" key={key}><dt><span className="team-defense-category">{label}</span>
      {tied ? <><span className="team-defense-tie">Tied · {f.leaders.length} players</span><ul className="team-defense-names" aria-label={`${label} leaders, tied`}>{f.leaders.map(l => <li key={l.id}>{link(l.id, l.name)}</li>)}</ul></>
        : <span className="team-defense-name">{link(f.leaders[0].id, f.leaders[0].name)}</span>}</dt>
      <dd><strong>{defenseValue(f.value)}</strong><span>{unit}{tied ? " each" : ""}</span>{solo !== undefined && <span className="team-defense-solo">{defenseValue(solo)} solo</span>}</dd></div>;
  };
  return <section className="team-block team-defense" aria-labelledby="team-defense-h">{heading}
    <p className="team-defense-intro">{shortName}’s season leaders on defense.</p>
    <dl className="team-defense-list">{DEFENSE_FAMILIES.map(([key, , , label]) => row(key, label, d.families![key]))}</dl>
    <p className="team-defense-fresh">Defense checked {checkedTime(d.checkedAt)}{d.stale || defense.failed ? " · Refresh delayed" : ""}.</p>
    <p className="team-defense-source">{DEFENSE_SOURCE_CUE}</p>
    {/* PV1-04: a failed revisit keeps the retained, still-gated values and says so, with an ordinary Retry. */}
    {defense.failed && <div className="team-defense-status" role="status"><p>Couldn’t refresh defensive leaders. Showing the last check.</p>{retryButton}</div>}
  </section>;
}

export type TeamScreenProps = {
  playerLink?: PlayerLinkFactory; teamId: string; season: TeamSeason | null; pending: boolean; failed: boolean; online: boolean; prefs: DukePreferences | null;
  /** #189 S4: the team's own validated schedule before board copies are merged; it must also permit every aggregate. */
  rawSeason?: TeamSeason | null;
  defense?: TeamDefenseProp;
  back: { title: string; detail: string; label: string }; onBack: () => void; onRetry: () => void;
  gameHref: (id: string) => string; onOpenGame: (id: string) => void; notice?: ReactNode;
};
/** A team's current season: record, yard leaders, averages, supported detail and the published schedule. */
export function TeamScreen({ teamId, season, rawSeason, pending, failed, online, prefs, back, onBack, onRetry, gameHref, onOpenGame, notice, playerLink, defense }: TeamScreenProps) {
  const backButton = <button type="button" className="back-button" data-focus-key="back" aria-label={back.label} onClick={onBack}><ChevronLeft size={22} aria-hidden="true" /><span className="back-text" aria-hidden="true"><span>{back.title}</span><small>{back.detail}</small></span></button>;
  const bar = <header className="game-bar">{backButton}<span className="team-bar-title" aria-hidden="true">{season?.team.abbreviation}</span><span className="bar-brand" aria-hidden="true"><span className="brand-icon"><Signal size={17} strokeWidth={3} /></span></span></header>;
  if (!season) {
    const waiting = pending || (!failed && online);
    return <div className="game-screen team-screen">{bar}{notice}
      <div className={`stats-empty unavailable team-unavailable`} role={waiting ? "status" : undefined}>
        <h1 className="team-title" tabIndex={-1}>{waiting ? "Loading team…" : "This team isn’t available"}</h1>
        {!waiting && <><p>{online ? "Its season couldn’t be loaded. Try again." : "You’re offline. It will load when you reconnect."}</p>
          <div className="team-actions"><button type="button" className="notice-button" data-focus-key="team-retry" onClick={onRetry} disabled={!online}>Retry</button><button type="button" className="notice-button" data-focus-key="back-2" onClick={onBack}>Back to {back.title === "Scores" ? "scores" : back.title.toLowerCase()}</button></div></>}
      </div>
    </div>;
  }
  const aggregates = protectedAggregates(season, rawSeason, prefs), team = season.team;
  const nextId = [...(season.regular.status === "complete" ? season.regular.entries : []), ...(season.postseason.status === "complete" ? season.postseason.entries : [])].find(entry => entry.game.state === "upcoming" && !dukeHidden(entry.game, prefs))?.game.id;
  const record = !aggregates.shown
    ? <span className="team-record">Record <b className="withheld">{aggregates.reason === "checking" ? "checking…" : aggregates.reason === "hidden" ? "hidden" : "not shown yet"}</b></span>
    : season.record ? <span className="team-record"><span aria-hidden="true">Record <b>{season.record.replaceAll("-", "–")}</b></span><span className="sr-only">Record: {recordWords(season.record)}</span></span>
    : <span className="team-record">Record unavailable</span>;
  let averages: ReactNode;
  if (!aggregates.shown) averages = aggregates.reason === "checking" ? <div className="stats-loading" role="status"><p>Checking your Duke settings…</p></div>
    : aggregates.reason === "hidden" ? <Notice title="Record and season statistics hidden">They include a Duke game your settings are hiding.</Notice>
    : <Notice title="Record and season statistics not shown yet">Part of this schedule couldn’t be loaded, so we can’t yet confirm they leave out Duke games you’ve hidden.</Notice>;
  else if (!season.stats) averages = <Notice title="Season averages unavailable" action={<button type="button" data-focus-key="retry-stats" onClick={onRetry} disabled={pending}><RefreshCw size={13} aria-hidden="true" />{pending ? "Retrying…" : "Retry"}</button>}>They couldn’t be loaded. The record and schedule are still available.</Notice>;
  else {
    const stats = season.stats, missing = Object.values(stats).some(([a, b]) => a === null || b === null);
    // One of two presentations is displayed, by the space actually available (a container query): the
    // comparison table, or, where its three columns can't fit (large text, 200% zoom), the same eight
    // values as a list with each value under its statistic and labeled. The other is display:none, so
    // assistive technology reads exactly one.
    averages = <div className="team-averages-wrap">
      <table className="stats-table team-averages">
        <caption>Regular season · per game</caption>
        <thead><tr><th scope="col"><span className="sr-only">Statistic</span></th><th scope="col" className="c-team">{team.shortName}<span className="sr-only"> ({team.name})</span></th><th scope="col" className="c-opp">Opponents</th></tr></thead>
        <tbody>{TEAM_STAT_ROWS.map(([key, label]) => <tr key={key}><th scope="row">{label}</th><td className="c-team"><Value value={stats[key][0]} /></td><td className="c-opp"><Value value={stats[key][1]} /></td></tr>)}</tbody>
      </table>
      <div className="team-averages-list">
        <p className="team-averages-basis">Regular season · per game</p>
        <dl>{TEAM_STAT_ROWS.map(([key, label]) => <div className="avg-stat" key={key}><dt>{label}</dt>
          <dd className="c-team"><span className="avg-side">{team.shortName}</span> <b><Value value={stats[key][0]} /></b></dd>
          <dd className="c-opp"><span className="avg-side">Opponents</span> <b><Value value={stats[key][1]} /></b></dd>
        </div>)}</dl>
      </div>
      <p className="stats-footnote">Opponents shows what {team.shortName} allowed per game.{missing && " — means a value is unavailable."}</p>
    </div>;
  }
  const refreshFailed = failed || season.stale;
  return <div className="game-screen team-screen">{bar}{notice}
    <div className="team-body"><div className="team-cols">
      <div className="team-side">
        <header className="team-head"><TeamLogo team={team} /><div className="team-id"><h1 className="team-title" tabIndex={-1}>{team.name}</h1><p className="team-meta"><span>{season.season.year} season</span><span className="sep" aria-hidden="true">·</span>{record}</p></div></header>
        {refreshFailed && <div className="feed-banner game-feed" role="alert"><CloudOff size={18} aria-hidden="true" /><span>{online ? "Couldn’t refresh this team." : "You’re offline."} Showing the season checked {checkedTime(season.checkedAt)}.</span>{online && <button type="button" onClick={onRetry} disabled={pending}>Retry</button>}</div>}
        <div className="team-near-record"><TeamGamePeek season={season} teamId={teamId} prefs={prefs} />
          <button type="button" className="team-schedule-jump" onClick={() => { const heading = document.getElementById("team-schedule-h"); heading?.scrollIntoView({ block: "start" }); heading?.focus({ preventScroll: true }); }}>Full schedule <ChevronRight size={15} aria-hidden="true" /></button>
        </div>
        <a className="team-browse-leaders" href={leadersHref({year:2026,category:"passing",team:teamId,conference:"all",page:1})}>Browse FBS leaders <ChevronRight size={15} aria-hidden="true"/></a>
        {aggregates.shown && <section className="team-block team-leaders" aria-labelledby="team-leaders-h">
          <div className="team-leaders-heading"><h2 id="team-leaders-h">Season leaders</h2><p>Regular season</p></div>
          <p className="team-leaders-intro">{team.shortName}’s yard leaders.</p>
          <dl className="team-leader-list">{TEAM_LEADER_ROWS.map(([key, label]) => {
            const row = season.leaders?.[key];
            return <div className="team-leader-row" key={key}><dt><span className="team-leader-category">{label}</span><span className={`team-leader-name${row ? "" : " team-leader-missing"}`}>{row ? (() => { const link = playerLink?.(row.athleteId, season.season.year); return link ? <a href={link.href} data-focus-key={`player-${row.athleteId}-${teamId}`} onClick={event => { if (plainClick(event)) { event.preventDefault(); link.open(); } }}>{row.name}</a> : row.name; })() : "Leader unavailable"}</span></dt>
              <dd>{row && <><strong>{row.yards.toLocaleString("en-US")}</strong><span>total yards</span></>}</dd></div>;
          })}</dl>
          {season.leaders?.checkedAt && <p className="team-fresh">Leaders checked {checkedTime(season.leaders.checkedAt)}{season.leaders.stale ? " · Refresh delayed" : ""}. Source update time unknown.</p>}
          {TEAM_LEADER_ROWS.some(([key]) => !season.leaders?.[key]) && <div className="team-leaders-status"><p>{season.leaders && TEAM_LEADER_ROWS.some(([key]) => season.leaders?.[key]) ? "Some season leaders couldn’t be loaded." : "Season leaders couldn’t be loaded."}</p><button type="button" className="notice-button" data-focus-key="leaders-retry" onClick={onRetry} disabled={pending || !online}>{pending ? "Retrying…" : "Retry"}</button></div>}
        </section>}
        {aggregates.shown && defense && <DefenseLeaders teamId={teamId} shortName={team.shortName} year={season.season.year} defense={defense} prefs={prefs} online={online} playerLink={playerLink} />}
        <section className="team-block" aria-labelledby="team-averages-h"><h2 id="team-averages-h">Season averages</h2>{averages}</section>
        {aggregates.shown && <TeamDetails season={season} />}
        {aggregates.shown && <TeamTurnovers key={`${season.checkedAt}|${rawSeason?.checkedAt ?? ""}|${season.rankings?.turnovers?.acquiredAt ?? ""}`} season={season} rawSeason={rawSeason} />}
        {aggregates.shown && <TeamRankings season={season} />}
      </div>
      <div className="team-main">
        <section className="team-block" aria-labelledby="team-schedule-h">
          <div className="team-schedule-heading"><h2 id="team-schedule-h" tabIndex={-1}>Schedule</h2></div>
          <p className="team-fresh"><span>Checked {checkedTime(season.checkedAt)}</span><span>Dates and kickoffs in Eastern Time</span></p>
          <div className="sched-wrap">
            <Section title="Regular season" section={season.regular} team={teamId} prefs={prefs} nextId={nextId} gameHref={gameHref} onOpenGame={onOpenGame} onRetry={onRetry} pending={pending} />
            <Section title="Postseason" section={season.postseason} team={teamId} prefs={prefs} nextId={nextId} gameHref={gameHref} onOpenGame={onOpenGame} onRetry={onRetry} pending={pending} />
          </div>
        </section>
      </div>
    </div></div>
  </div>;
}
