import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { build } from "esbuild";
import { game } from "./helpers.mjs";

// The view bundle imports this test's own React, so one instance renders it.
const shared = { name: "shared-react", setup(b) { b.onResolve({ filter: /^(?:react(?:\/jsx-runtime)?|lucide-react)$/ }, args => ({ path: import.meta.resolve(args.path), external: true })); } };
const output = await build({
  stdin: { contents: "export { TeamScreen } from './components/team-screen.tsx'; export { GameScreen } from './components/game-screen.tsx'; export { scheduleSection, seasonStats } from './lib/team-season-server.ts'; export { defaultDukePreferences } from './lib/duke-visibility.ts';", resolveDir: fileURLToPath(new URL("..", import.meta.url)), loader: "ts" },
  absWorkingDir: fileURLToPath(new URL("..", import.meta.url)), bundle: true, platform: "node", format: "esm", jsx: "automatic", write: false, plugins: [shared],
});
const ui = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString("base64")}`);
const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/espn-team-season-${name}.json`, import.meta.url), "utf8"));
const DUKE = fixture("duke-2026"), UNC = fixture("unc-2026");
const CHECKED = "2026-10-19T05:04:44.000Z"; // 1:04 AM ET.
const text = html => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const SHARED = "401858266";

function season(team = "150", changes = {}) {
  const duke = team === "150", raw = duke ? DUKE : UNC;
  return {
    v: 1, team: duke ? { id: "150", name: "Duke Blue Devils", shortName: "Duke", abbreviation: "DUKE", logo: null } : { id: "153", name: "North Carolina Tar Heels", shortName: "North Carolina", abbreviation: "UNC", logo: null },
    season: { year: 2026 }, record: duke ? "4-2" : null, stats: ui.seasonStats(raw.stats, team, 2026),
    regular: ui.scheduleSection(duke ? raw.regular : raw.schedule, team, 2026, 2, CHECKED), postseason: { status: "complete", entries: [] }, checkedAt: CHECKED, ...changes,
  };
}
const prefs = (changes = {}) => ({ ...ui.defaultDukePreferences(), ...changes });
function render(value, { team = value?.team.id ?? "150", p = prefs(), pending = false, failed = false, online = true, back, raw } = {}) {
  return renderToStaticMarkup(createElement(ui.TeamScreen, {
    teamId: team, season: value, rawSeason: raw, pending, failed, online, prefs: p,
    back: back ?? { title: "Scores", detail: "Today", label: "Back to scores, Today" }, onBack() {}, onRetry() {},
    gameHref: id => `/?event=${id}&team=${team}`, onOpenGame() {},
  }));
}
const links = html => [...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map(m => m[1].replaceAll("&amp;", "&"));
const scheduleLinks = html => [...html.matchAll(/<a class="sched-row" [^>]*href="([^"]*)"/g)].map(m => m[1].replaceAll("&amp;", "&"));
const browseLink = '/leaders?season=2026&category=passing&conference=all&team=150&page=1';

test("a complete Duke page: season, source record, four labeled pairs and all 12 games as in-app links", () => {
  const html = render(season(), { back: { title: "Game", detail: "TULN at DUKE", label: "Back to game, Tulane at Duke" } });
  assert.match(html, /<h1 class="team-title" tabindex="-1">Duke Blue Devils<\/h1>/);
  assert.match(text(html), /2026 season · Record 4–2/);
  assert.match(html, /<span class="sr-only">Record: 4 wins, 2 losses<\/span>/);
  assert.match(html, /aria-label="Back to game, Tulane at Duke"/);
  assert.match(html, /<caption>Regular season · per game<\/caption>/);
  assert.match(html, /<th scope="col" class="c-team">Duke<span class="sr-only"> \(Duke Blue Devils\)<\/span><\/th><th scope="col" class="c-opp">Opponents<\/th>/);
  const rows = [...html.matchAll(/<tr><th scope="row">([^<]+)<\/th><td class="c-team">([^<]+)<\/td><td class="c-opp">([^<]+)<\/td><\/tr>/g)].map(m => m.slice(1));
  assert.deepEqual(rows, [["Points", "31.7", "16.0"], ["Total yards", "442.7", "292.7"], ["Passing yards", "233.2", "200.2"], ["Rushing yards", "209.5", "92.5"]]);
  // The narrow presentation carries the same values, each labeled with its side (CSS displays one of the two).
  const items = [...html.matchAll(/<div class="avg-stat"><dt>([^<]+)<\/dt><dd class="c-team"><span class="avg-side">Duke<\/span> <b>([^<]+)<\/b><\/dd><dd class="c-opp"><span class="avg-side">Opponents<\/span> <b>([^<]+)<\/b><\/dd><\/div>/g)].map(m => m.slice(1));
  assert.deepEqual(items, rows);
  assert.match(html, /<p class="team-averages-basis">Regular season · per game<\/p>/);
  assert.match(text(html), /Opponents shows what Duke allowed per game\./);
  // Every schedule game is still a same-root game link; the independent browser entry has its own scope.
  const hrefs = scheduleLinks(html);
  assert.equal(hrefs.length, 12);
  for (const href of hrefs) assert.match(href, /^\/\?event=\d+&team=150$/);
  assert.deepEqual(links(html).filter(href => href.startsWith('/leaders')), [browseLink]);
  assert.match(text(html), /Browse FBS leaders/);
  assert.doesNotMatch(html, /espn\.com|target="_blank"|Gamecast/);
  assert.match(text(html), /Regular season 12 games/);
  assert.match(text(html), /Postseason No postseason games are listed yet\./);
  assert.match(text(html), /Checked Oct 19, 1:04 AM ET Dates and kickoffs in Eastern Time/);
  assert.doesNotMatch(text(html), /\b(?:EDT|EST)\b/, "no single daylight or standard abbreviation for a season that spans both");
  // Genuine kickoffs on both sides of the November time change, each converted on its own date.
  const row = id => text(html.match(new RegExp(`<a class="sched-row" href="/\\?event=${id}[^"]*".*?</a>`))[0]);
  assert.match(row("401858271"), /Fri, Oct 23 , 7:00 PM/, "2026-10-23T23:00Z is 7:00 PM EDT");
  assert.match(row("401858303"), /Fri, Nov 20 , 7:30 PM/, "2026-11-21T00:30Z is 7:30 PM EST, on the Eastern day before the UTC date");
  // The first game: date, full opponent name, home, result for Duke, accessible result words.
  const first = html.match(/<li class="sched-item"><a class="sched-row" href="\/\?event=401858209[^"]*".*?<\/a><\/li>/)[0];
  assert.match(text(first), /Sat, Sep 5/);
  assert.match(first, /<span class="s-ha" aria-hidden="true">vs<\/span><span class="sr-only">, home versus <\/span>/);
  assert.match(first, /<span class="s-name">Tulane Green Wave<\/span>/);
  assert.match(first, /<span class="s-res w" aria-hidden="true"><b>W<\/b> 17–\d+<\/span>/);
  assert.match(first, /<span class="sr-only">, Won 17 to \d+<\/span>/);
  // Unconfirmed kickoffs say so; the next game is marked once.
  assert.match(text(html), /Time TBD/);
  assert.equal((html.match(/class="s-next"/g) || []).length, 1);
});

test("a hidden Duke game shows only its date: no opponent, score, result, link or record and averages", () => {
  const value = season(), finalGame = value.regular.entries[0];
  const html = render(value, { p: prefs({ manual: { [finalGame.game.id]: true } }) });
  assert.doesNotMatch(html, new RegExp(`${finalGame.game.id}|Tulane|TULN|Won 17`));
  assert.match(html, /<div class="sched-row is-hidden"><span class="s-when"><span class="s-date">Sat, Sep 5<\/span><\/span><span class="s-opp">Duke game hidden by your settings<\/span>/);
  assert.equal(scheduleLinks(html).length, 11);
  assert.ok(links(html).includes(browseLink));
  assert.match(text(html), /Record hidden/);
  assert.doesNotMatch(html, /Record <b>4–2|4 wins|<table/);
  assert.match(text(html), /Record and season statistics hidden They include a Duke game your settings are hiding\./);
  // A hidden game that hasn't started hides its row only.
  const upcoming = value.regular.entries.find(e => e.game.state === "upcoming").game.id;
  const later = render(value, { p: prefs({ manual: { [upcoming]: true } }) });
  assert.equal(scheduleLinks(later).length, 11);
  assert.match(later, /<table/); assert.match(text(later), /Record 4–2/);
});

test("before preferences load, every Duke game is concealed and aggregates wait", () => {
  const html = render(season(), { p: null });
  assert.equal(scheduleLinks(html).length, 0);
  assert.deepEqual(links(html), [browseLink], 'only the public team-scoped browser entry remains; no hidden-game links');
  assert.equal((html.match(/is-hidden/g) || []).length, 12);
  assert.match(text(html), /Checking your Duke settings…/);
  assert.doesNotMatch(html, /<table|Record <b>4–2|4 wins/);
});

test("the opponent's page conceals the shared Duke game and withholds its aggregates once that game has started (SYNTHETIC state)", () => {
  const value = season("153");
  const entry = value.regular.entries.find(e => e.game.id === SHARED);
  Object.assign(entry.game, { state: "final", started: true });
  const hide = prefs({ manual: { [SHARED]: true } });
  const html = render(value, { p: hide });
  assert.doesNotMatch(html, new RegExp(SHARED));
  assert.match(text(html), /Duke game hidden by your settings/);
  assert.match(text(html), /Record and season statistics hidden/);
  assert.doesNotMatch(html, /<table/);
  // Shown normally: the full name of the opponent and the same in-app link pattern.
  const shown = render(value);
  assert.match(shown, /<span class="s-name">Duke Blue Devils<\/span>/);
  assert.ok(links(shown).includes(`/?event=${SHARED}&team=153`));
  assert.match(text(shown), /Record unavailable/);
});

test("incomplete coverage, missing statistics and missing values are explicit", () => {
  const partial = render(season("150", { postseason: { status: "unavailable" } }));
  assert.match(text(partial), /Record not shown yet/);
  assert.match(text(partial), /Record and season statistics not shown yet/);
  assert.match(text(partial), /Postseason games couldn’t be loaded/);
  assert.equal(scheduleLinks(partial).length, 12);
  const noStats = render(season("150", { stats: null }));
  assert.match(text(noStats), /Season averages unavailable/);
  assert.match(text(noStats), /Record 4–2/);
  const gaps = season(); gaps.stats = { ...gaps.stats, rushingYards: ["209.5", null] };
  const html = render(gaps);
  assert.match(html, /<td class="c-opp"><span class="stat-missing" aria-label="Unavailable">—<\/span><\/td>/);
  assert.match(text(html), /— means a value is unavailable\./);
  const noRegular = render(season("150", { regular: { status: "unavailable" } }));
  assert.match(text(noRegular), /Regular season games couldn’t be loaded/);
  const stale = render(season("150", { stale: true }));
  assert.match(text(stale), /Couldn’t refresh this team\. Showing the season checked Oct 19, 1:04 AM ET\./);
});

test("loading, unavailable and offline states keep a focusable heading and a way back", () => {
  assert.match(render(null, { team: "150", pending: true }), /<h1 class="team-title" tabindex="-1">Loading team…<\/h1>/);
  const failed = render(null, { team: "150", failed: true, back: { title: "Scores", detail: "Today", label: "Back to scores, Today" } });
  assert.match(text(failed), /This team isn’t available Its season couldn’t be loaded\. Try again\. Retry Back to scores/);
  assert.match(text(render(null, { team: "150", online: false })), /You’re offline\. It will load when you reconnect\./);
});

test("the game screen's team links are quiet, in-app, outside the aria-hidden score grid, and absent when the game is unavailable", () => {
  const g = game({ id: "401858209", state: "final", status: "Final", teams: [
    { id: "2655", name: "Tulane", abbreviation: "TULN", logo: null, score: 10, rank: null, record: "", conferenceId: null },
    { id: "150", name: "Duke", abbreviation: "DUKE", logo: null, score: 17, rank: null, record: "", conferenceId: null },
  ] });
  const props = { game: g, loading: false, board: null, scopeError: false, backLabel: "Today", section: "team", onSection() {}, onBack() {},
    teamLinks: [{ id: "2655", name: "Tulane", href: "/?team=2655" }, { id: "150", name: "Duke", href: "/?team=150" }], onOpenTeam() {},
    back: { title: "Duke", detail: "Schedule", label: "Back to Duke schedule" } };
  const html = renderToStaticMarkup(createElement(ui.GameScreen, props));
  assert.match(html, /<nav class="team-links" aria-label="Team seasons"><span class="team-links-label" aria-hidden="true">Season &amp; schedule<\/span><a href="\/\?team=2655" data-focus-key="team-2655" aria-label="Tulane season and schedule">/);
  assert.deepEqual(links(html), ["/?team=2655", "/?team=150"]);
  // After the masthead (whose score grid is aria-hidden), before the section navigation.
  assert.ok(html.indexOf('class="team-links"') > html.indexOf("</section>"));
  assert.ok(html.indexOf('class="team-links"') < html.indexOf('class="view-nav"'));
  assert.match(html, /aria-label="Back to Duke schedule"/);
  assert.match(text(html), /Duke Schedule/);
  const hidden = renderToStaticMarkup(createElement(ui.GameScreen, { ...props, game: null }));
  assert.equal(links(hidden).length, 0);
  assert.match(text(hidden), /It isn’t on this team’s schedule, or it’s hidden by your settings\. Back to Duke/);
  // Without a team target, the existing Scores wording is unchanged.
  const plain = renderToStaticMarkup(createElement(ui.GameScreen, { ...props, back: undefined, teamLinks: undefined }));
  assert.match(plain, /aria-label="Back to scores, Today"/);
  assert.equal(links(plain).length, 0);
});

const leaderRows = { year: 2026, seasonType: 2, passingYards: { athleteId: "4870906", name: "Arch Manning", yards: 1295 }, rushingYards: { athleteId: "4871053", name: "Hollywood Smothers", yards: 289 }, receivingYards: { athleteId: "5218633", name: "Ryan Wingo", yards: 345 } };
test("season leaders precede unchanged averages, with full names, regular-season basis and total-yard units", () => {
  const html = render(season("150", { leaders: leaderRows }));
  assert.ok(html.indexOf("Season leaders") < html.indexOf("Season averages"));
  for (const name of ["Arch Manning", "Hollywood Smothers", "Ryan Wingo"]) assert.match(html, new RegExp(name));
  assert.match(text(html), /Season leaders Regular season Duke’s yard leaders. Passing Arch Manning 1,295 total yards Rushing Hollywood Smothers 289 total yards Receiving Ryan Wingo 345 total yards/);
  assert.equal(scheduleLinks(html).length, 12, "all real schedule routes remain");
  assert.deepEqual(links(html).filter(href => !href.startsWith('/?event=')), [browseLink], 'no fictitious player routes; only the explicit browser entry is new');
  const partial = render(season("150", { leaders: { ...leaderRows, rushingYards: null } }));
  assert.match(text(partial), /Rushing Leader unavailable/); assert.doesNotMatch(partial, /Hollywood Smothers|>289</);
  assert.match(text(partial), /Some season leaders couldn’t be loaded/);
  assert.match(render(season("150", { leaders: null }), { online: false }), /data-focus-key="leaders-retry" disabled=""/);
});
test("every aggregate withholding reason omits leader names and totals from all markup", () => {
  const full = season("150", { leaders: leaderRows });
  for (const [value, p] of [[full, null], [full, prefs({ rules: [{ from: 0, mode: "hide" }] })], [{ ...full, postseason: { status: "unavailable" } }, prefs()]]) {
    const html = render(value, { p });
    assert.doesNotMatch(html, /Arch Manning|Hollywood Smothers|Ryan Wingo|1,295|>289<|>345<|team-leader-row/);
  }
  // SYNTHETIC complete Duke-free coverage: null preferences must not blanket-hide aggregates.
  const dukeFree = { ...full, regular: { status: "complete", entries: [] } };
  assert.match(render(dukeFree, { p: null }), /Arch Manning/);
});

// SYNTHETIC transport state with genuine Texas numerator/game values; full national
// ordinal correctness is checked separately from current complete raw source capture.
const rankRows={year:2026,games:6,population:138,checkedAt:CHECKED,stale:false,metrics:Object.fromEntries(['totalYards','netPassingYards','rushingYards','totalYardsOpponent','netPassingYardsOpponent','rushingYardsOpponent'].map((k,i)=>[k,{total:[2168,1361,807,1635,997,638][i],games:6,rank:[93,74,102,11,12,27][i],population:138,coverage:138,tied:false}]))};
test('separate yardage ranking section follows ESPN averages, with units/source/basis, delayed and partial states',()=>{
 const s=season('150',{rankings:rankRows}),html=render(s);
 assert.ok(html.indexOf('Season averages')<html.indexOf('FBS statistical rankings'));assert.ok(html.indexOf('FBS statistical rankings')<html.indexOf('id="team-schedule-h"'));
 const words=text(html);assert.match(words,/2026 season · per-game averages Yardage: 6 games reported by CFBD for Duke Scoring: completed games unavailable/);assert.match(words,/Total yards Offense 361.3 93 of 138 Defense · allowed 272.5 11 of 138/);assert.match(words,/Passing yards \(net\)/);assert.match(words,/statistical ranks, not poll rankings/);assert.match(words,/Source update time unknown/);assert.match(html,/<details class="rank-explainer"><summary>How these rankings work<\/summary>/);
 // #189: an older snapshot without scoring keeps every yardage value and says scoring is unavailable, never zero.
 assert.match(words,/Scoring \(points per game\) Offense Value unavailable Defense · allowed Value unavailable/);assert.doesNotMatch(words,/Some statistics are incomplete/);assert.doesNotMatch(html,/>0\.0</);
 const partial=structuredClone(rankRows);partial.metrics.rushingYards.rank=null;partial.metrics.rushingYards.coverage=137;partial.stale=true;assert.match(text(render(season('150',{rankings:partial}))),/Refresh delayed.*National rank unavailable.*Some statistics are incomplete/);
 assert.match(text(render(season('150',{rankings:null}))),/Rankings unavailable/);
});
// #189 genuine independently verified current Texas scoring (10 completed games, 302 scored, 178 allowed, tied 48 / 16 of 138).
const texasScoring={basis:'regular-completed',year:2026,games:10,population:138,checkedAt:CHECKED,offense:{total:302,games:10,rank:48,population:138,coverage:138,tied:true},defense:{total:178,games:10,rank:16,population:138,coverage:138,tied:false}};
test('#189 fourth Scoring row: points per game, own completed-games cue, direction, ties and methodology after unchanged yardage rows',()=>{
 const html=render(season('150',{rankings:{...rankRows,scoring:texasScoring}})),words=text(html);
 assert.match(words,/Yardage: 6 games reported by CFBD for Duke Scoring: 10 completed regular-season games/);
 const rows=[...html.matchAll(/<div class="rank-row"><dt>([^<]+)<\/dt>/g)].map(m=>m[1]);
 assert.deepEqual(rows.slice(-4),['Total yards','Passing yards (net)','Rushing yards','Scoring (points per game)']);
 assert.match(words,/Rushing yards Offense 134.5 102 of 138 Defense · allowed 106.3 27 of 138 Scoring \(points per game\) Offense 30.2 Tied 48 of 138 Defense · allowed 17.8 16 of 138/);
 assert.match(words,/Higher offense values and lower allowed values rank first\./);
 assert.match(words,/Scoring uses the points each team scored and allowed in its completed 2026 regular-season games reported by CFBD, including games against FCS opponents, divided by those games\./);
 assert.match(words,/No regular-season or postseason-only scope is claimed for the yardage rows\./);assert.doesNotMatch(words,/Some statistics are incomplete/);
 const partial=structuredClone(texasScoring);partial.offense.rank=null;partial.offense.tied=false;partial.defense.rank=null;partial.offense.coverage=partial.defense.coverage=137;
 assert.match(text(render(season('150',{rankings:{...rankRows,scoring:partial}}))),/Offense 30.2 National rank unavailable.*Some statistics are incomplete/);
 const zero=structuredClone(texasScoring);zero.games=zero.offense.games=zero.defense.games=1;zero.offense.total=0;assert.match(text(render(season('150',{rankings:{...rankRows,scoring:zero}}))),/Scoring: 1 completed regular-season game Total yards .*Scoring \(points per game\) Offense 0\.0 /);
});
test('all aggregate gate reasons omit every rankings value/control from rendered and assistive markup',()=>{
 const s=season('150',{rankings:{...rankRows,scoring:texasScoring}});
 for(const [value,p]of [[s,null],[s,prefs({rules:[{from:0,mode:'hide'}]})],[{...s,postseason:{status:'unavailable'}},prefs()]])assert.doesNotMatch(render(value,{p}),/FBS statistical rankings|361.3|93 of 138|rank-cell|How these rankings work|Scoring \(points per game\)|30\.2|Tied 48|completed regular-season/);
});
test('#189 S4 SYNTHETIC raw started hidden Duke game withholds every aggregate even when the merged board copy is upcoming',()=>{
 const raw=season('153',{rankings:{...rankRows,scoring:texasScoring}}),entry=raw.regular.entries.find(e=>e.game.id===SHARED);
 Object.assign(entry.game,{state:'final',started:true});
 const merged=structuredClone(raw);Object.assign(merged.regular.entries.find(e=>e.game.id===SHARED).game,{state:'upcoming',started:false,period:0});
 const hide=prefs({manual:{[SHARED]:true}}),sentinel=/FBS statistical rankings|Scoring \(points per game\)|30\.2|Tied 48|rank-cell|Record unavailable/;
 assert.match(render(merged,{p:hide}),/FBS statistical rankings/,'merged alone would show');
 const html=render(merged,{p:hide,raw});assert.doesNotMatch(html,sentinel);assert.match(text(html),/Record and season statistics hidden/);
 assert.doesNotMatch(render(merged,{p:null,raw}),sentinel);
 assert.doesNotMatch(render(merged,{p:prefs(),raw:{...raw,postseason:{status:'unavailable'}}}),sentinel);
 assert.match(render(merged,{p:prefs(),raw}),/Scoring \(points per game\)/,'shown when both permit');
});

// Genuine November19 detail projection; base Duke schedule below is explicitly SYNTHETIC usage.
const detailRaw = JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-detail-unc-2026.json', import.meta.url), 'utf8'));
const fourthRaw = JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-fourth-down-unc-2026.json', import.meta.url), 'utf8'));
const { seasonDetails } = await import('./helpers.mjs').then(({ bundle }) => bundle('lib/team-season-server.ts'));
const penaltyRaw = JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-penalties-unc-2026.json', import.meta.url), 'utf8'));
const fieldGoalRaw = JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-field-goals-unc-2026.json', import.meta.url), 'utf8'));
const driveRaw = JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-drive-unc-2026.json', import.meta.url), 'utf8'));
const detailRows = { ...seasonDetails(penaltyRaw, '153', 2026, '2026-11-28T17:53:27.767Z'), fieldGoals: seasonDetails(fieldGoalRaw, '153', 2026, '2026-11-28T17:53:27.767Z').fieldGoals, firstDowns: seasonDetails(driveRaw, '153', 2026, '2026-11-28T17:53:27.767Z').firstDowns, punting: seasonDetails(driveRaw, '153', 2026, '2026-11-28T17:53:27.767Z').punting };
test('supported regular-season detail follows unchanged averages and precedes ranks with specific sides and units', () => {
  const s = season('153', { details: detailRows, rankings: rankRows, regular: { status: 'complete', entries: [] } });
  const html = render(s), words = text(html);
  assert.ok(html.indexOf('team-averages-h') < html.indexOf('team-detail-h'));
  assert.ok(html.indexOf('team-detail-h') < html.indexOf('team-rankings-h'));
  assert.match(words, /Season detail 2026 regular season Interceptions, sacks, first downs and penalties are season totals\. Interceptions Made 7 Thrown 9 Sacks Made 20 Allowed 27 Third-down conversions Offense 46\.5% 66 of 142 converted Defense allowed 44\.0% 70 of 159 converted Fourth-down conversions Offense 57\.9% 11 of 19 converted Defense allowed 43\.8% 14 of 32 converted Penalties Team 57 penalties 446 yards Opponents 61 penalties 560 yards Field goals Team 58\.8% 10 of 17 made Opponents 80\.0% 16 of 20 made First downs Offense 231 Defense allowed 231 Gross punting \(yards per punt\) Team 41\.3 33 punts Opponents 39\.8 32 punts/);
  assert.match(words, /Defense allowed shows opponents’ first downs and third- and fourth-down conversions\. Gross punting excludes return adjustments\./);
  assert.match(words, /Statistics checked Nov 28, 12:53 PM ET\. Source update time unknown\./);
  assert.doesNotMatch(words, /Total turnovers|Fumbles/);
  assert.equal(scheduleLinks(html).length, 0);
});
test('SYNTHETIC partial and zero-attempt detail is explicit without turning unknowns into zero', () => {
  const details = structuredClone(detailRows); details.interceptionsMade = null; details.thirdDown.offense = { converted: 0, attempted: 0 };
  const html = render(season('150', { details }));
  assert.match(html, /Made<\/span><b><span class="stat-missing" aria-label="Unavailable">—<\/span>/);
  assert.match(text(html), /0 of 0 converted/); assert.doesNotMatch(html, />0\.0%</);
  assert.match(text(html), /No conversion percentage is shown without an attempt\./);
  assert.match(text(html), /— means a value is unavailable\./);
  assert.match(text(render(season('150', { details: null }))), /Season detail unavailable.*rest of this page is still available/);
});
test('SYNTHETIC every aggregate gate reason removes detail title, values, metadata and accessible markup', () => {
  const full = season('150', { details: detailRows });
  const sentinel = /team-season-detail|team-detail-h|46\.5%|44\.0%|57\.9%|43\.8%|66 of 142|70 of 159|11 of 19|14 of 32|Statistics checked Nov 28/;
  for (const [s, p] of [[full, null], [full, prefs({ rules: [{ from: 0, mode: 'hide' }] })], [{ ...full, regular: { status: 'unavailable' } }, prefs()], [{ ...full, postseason: { status: 'unavailable' } }, prefs()]]) assert.doesNotMatch(render(s, { p }), sentinel);
  const opponent = season('153', { details: detailRows });
  const shared = opponent.regular.entries.find(e => e.game.id === SHARED); Object.assign(shared.game, { state: 'final', started: true });
  assert.doesNotMatch(render(opponent, { p: prefs({ manual: { [SHARED]: true } }) }), sentinel);
  const safe = { ...full, regular: { status: 'complete', entries: [] } };
  assert.match(render(safe, { p: null }), /team-season-detail/, 'complete Duke-free coverage remains useful before preferences load');
});
