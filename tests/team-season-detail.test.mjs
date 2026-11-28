import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bundle } from './helpers.mjs';

const { seasonDetails } = await bundle('lib/team-season-server.ts');
const { parseTeamSeason, parseSeasonDetails } = await bundle('lib/team-season.ts');
const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/espn-team-season-detail-${name}-2026.json`, import.meta.url), 'utf8'));
const fourthFixture = name => JSON.parse(readFileSync(new URL(`./fixtures/espn-team-season-fourth-down-${name}-2026.json`, import.meta.url), 'utf8'));
const TEXAS = fixture('texas'), UNC = fixture('unc');
const PEN_TEXAS = JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-penalties-texas-2026.json', import.meta.url), 'utf8'));
const PEN_UNC = JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-penalties-unc-2026.json', import.meta.url), 'utf8'));
const FG_TEXAS = JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-field-goals-texas-2026.json', import.meta.url), 'utf8'));
const FG_UNC = JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-field-goals-unc-2026.json', import.meta.url), 'utf8'));
const DRIVE_TEXAS = JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-drive-texas-2026.json', import.meta.url), 'utf8'));
const DRIVE_UNC = JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-drive-unc-2026.json', import.meta.url), 'utf8'));
const penaltyCategories = (raw, opponent = false) => opponent ? raw.results.opponent : raw.results.stats.categories;
const penaltyCategory = (raw, opponent = false) => penaltyCategories(raw, opponent).find(c => c.name === 'miscellaneous');
const penaltyStat = (raw, name, opponent = false) => penaltyCategory(raw, opponent).stats.find(s => s.name === name);
const CHECKED = '2026-11-19T20:22:17.000Z';
const expected = (year, made, thrown, sacksMade, sacksAllowed, offense, allowed, fourthOffense = null, fourthAllowed = null) => ({ year, seasonType: 2, checkedAt: CHECKED, interceptionsMade: made, interceptionsThrown: thrown, sacksMade, sacksAllowed, thirdDown: { offense: { converted: offense[0], attempted: offense[1] }, allowed: { converted: allowed[0], attempted: allowed[1] } }, fourthDown: { offense: fourthOffense, allowed: fourthAllowed }, penalties: { team: null, opponents: null }, fieldGoals: { team: null, opponents: null }, firstDowns: { offense: null, allowed: null }, punting: { team: null, opponents: null } });
const categories = (raw, opponent = false) => opponent ? raw.results.opponent : raw.results.stats.categories;
const category = (raw, name, opponent = false) => categories(raw, opponent).find(c => c.name === name);
const stat = (raw, cat, name, opponent = false) => category(raw, cat, opponent).stats.find(s => s.name === name);

test('genuine November19 regular-season detail has verified direction and count/rate bases for both teams', () => {
  assert.deepEqual(seasonDetails(TEXAS, '251', 2026, CHECKED), expected(2026, 9, 10, 30, 30, [57, 141], [51, 154]));
  assert.deepEqual(seasonDetails(UNC, '153', 2026, CHECKED), expected(2026, 7, 7, 19, 26, [58, 125], [65, 149]));
  // UNC's unequal sacks, and Texas's unequal interceptions, distinguish made from suffered.
  const d = seasonDetails(UNC, '153', 2026, CHECKED);
  assert.equal((d.thirdDown.offense.converted / d.thirdDown.offense.attempted * 100).toFixed(1), '46.4');
  assert.equal((d.thirdDown.allowed.converted / d.thirdDown.allowed.attempted * 100).toFixed(1), '43.6');
  assert.ok(!JSON.stringify(d).match(/fumble|takeaway|giveaway|turnover/i));
});
test('genuine November28 penalties are independently captured and point to committing side', () => {
  const texas = seasonDetails(PEN_TEXAS, '251', 2026, CHECKED);
  const unc = seasonDetails(PEN_UNC, '153', 2026, CHECKED);
  assert.deepEqual(texas.penalties, { team: { count: 77, yards: 718 }, opponents: { count: 81, yards: 702 } });
  assert.deepEqual(unc.penalties, { team: { count: 57, yards: 446 }, opponents: { count: 61, yards: 560 } });
});
test('genuine November28 field goals retain counts and derive the expected rates for both sides', () => {
  const texas = seasonDetails(FG_TEXAS, '251', 2026, CHECKED);
  const unc = seasonDetails(FG_UNC, '153', 2026, CHECKED);
  assert.deepEqual(texas.fieldGoals, { team: { made: 21, attempted: 22 }, opponents: { made: 18, attempted: 28 } });
  assert.deepEqual(unc.fieldGoals, { team: { made: 10, attempted: 17 }, opponents: { made: 16, attempted: 20 } });
  assert.equal((texas.fieldGoals.team.made / texas.fieldGoals.team.attempted * 100).toFixed(1), '95.5');
  assert.equal((texas.fieldGoals.opponents.made / texas.fieldGoals.opponents.attempted * 100).toFixed(1), '64.3');
  assert.equal((unc.fieldGoals.team.made / unc.fieldGoals.team.attempted * 100).toFixed(1), '58.8');
  assert.equal((unc.fieldGoals.opponents.made / unc.fieldGoals.opponents.attempted * 100).toFixed(1), '80.0');
});
test('genuine projected aggregate first downs and gross punting preserve source values for both sides', () => {
  const texas = seasonDetails(DRIVE_TEXAS, '251', 2026, CHECKED), unc = seasonDetails(DRIVE_UNC, '153', 2026, CHECKED);
  assert.deepEqual(texas.firstDowns, { offense: 237, allowed: 207 });
  assert.deepEqual(texas.punting, { team: { punts: 50, yards: 2086 }, opponents: { punts: 65, yards: 2780 } });
  assert.equal((texas.punting.team.yards / texas.punting.team.punts).toFixed(1), '41.7');
  assert.equal((texas.punting.opponents.yards / texas.punting.opponents.punts).toFixed(1), '42.8');
  assert.deepEqual(unc.firstDowns, { offense: 231, allowed: 231 });
  assert.deepEqual(unc.punting, { team: { punts: 33, yards: 1363 }, opponents: { punts: 32, yards: 1273 } });
  assert.equal((unc.punting.team.yards / unc.punting.team.punts).toFixed(1), '41.3');
  assert.equal((unc.punting.opponents.yards / unc.punting.opponents.punts).toFixed(1), '39.8');
});
test('SYNTHETIC aggregate drive values fail independently, validate grouped counts, and never infer a subcategory sum', () => {
  const wrongGross = structuredClone(DRIVE_TEXAS); stat(wrongGross, 'punting', 'grossAvgPuntYards').displayValue = '39.0';
  assert.equal(seasonDetails(wrongGross, '251', 2026, CHECKED).punting.team, null);
  assert.deepEqual(seasonDetails(wrongGross, '251', 2026, CHECKED).punting.opponents, { punts: 65, yards: 2780 });
  const malformedGroup = structuredClone(DRIVE_TEXAS); stat(malformedGroup, 'punting', 'puntYards').displayValue = '20,86';
  assert.equal(seasonDetails(malformedGroup, '251', 2026, CHECKED).punting.team, null);
  const conflict = structuredClone(DRIVE_TEXAS); stat(conflict, 'miscellaneous', 'firstDowns').value = 236;
  assert.equal(seasonDetails(conflict, '251', 2026, CHECKED).firstDowns.offense, null);
  assert.equal(seasonDetails(conflict, '251', 2026, CHECKED).firstDowns.allowed, 207);
  // UNC source aggregate is 231 although the separately published subcategories sum to 230.
  assert.equal(seasonDetails(DRIVE_UNC, '153', 2026, CHECKED).firstDowns.allowed, 231);
  const zero = structuredClone(DRIVE_TEXAS);
  for (const name of ['punts', 'puntYards']) Object.assign(stat(zero, 'punting', name), { value: 0, displayValue: '0' });
  Object.assign(stat(zero, 'punting', 'grossAvgPuntYards'), { value: 0, displayValue: '0.0' });
  stat(zero, 'punting', 'totalPuntsYards').displayValue = '0-0';
  assert.deepEqual(seasonDetails(zero, '251', 2026, CHECKED).punting.team, { punts: 0, yards: 0 });
  stat(zero, 'punting', 'grossAvgPuntYards').value = 1;
  assert.equal(seasonDetails(zero, '251', 2026, CHECKED).punting.team, null, 'a nonzero supplied average with zero punts is contradictory');
  const noDisplays = structuredClone(DRIVE_TEXAS);
  for (const name of ['punts', 'puntYards']) delete stat(noDisplays, 'punting', name).displayValue;
  assert.deepEqual(seasonDetails(noDisplays, '251', 2026, CHECKED).punting.team, { punts: 50, yards: 2086 });
});
test('SYNTHETIC field goal data validates count pairs and supplied rate corroboration independently', () => {
  const missing = structuredClone(FG_TEXAS); category(missing, 'kicking').stats = category(missing, 'kicking').stats.filter(s => s.name !== 'fieldGoalPct');
  assert.deepEqual(seasonDetails(missing, '251', 2026, CHECKED).fieldGoals.team, { made: 21, attempted: 22 });
  const invalid = structuredClone(FG_TEXAS); stat(invalid, 'kicking', 'fieldGoalAttempts').value = 20;
  assert.equal(seasonDetails(invalid, '251', 2026, CHECKED).fieldGoals.team, null);
  const conflict = structuredClone(FG_TEXAS); stat(conflict, 'kicking', 'fieldGoalPct').value = 90;
  assert.equal(seasonDetails(conflict, '251', 2026, CHECKED).fieldGoals.team, null);
  assert.deepEqual(seasonDetails(conflict, '251', 2026, CHECKED).fieldGoals.opponents, { made: 18, attempted: 28 });
  const zero = structuredClone(FG_TEXAS);
  for (const name of ['fieldGoalsMade', 'fieldGoalAttempts', 'fieldGoalPct']) Object.assign(stat(zero, 'kicking', name), { value: 0, displayValue: '0' });
  assert.deepEqual(seasonDetails(zero, '251', 2026, CHECKED).fieldGoals.team, { made: 0, attempted: 0 });
});
test('SYNTHETIC penalties validate each side independently and require separate count and yard values', () => {
  const missing = structuredClone(PEN_TEXAS); penaltyCategory(missing).stats = penaltyCategory(missing).stats.filter(s => s.name !== 'totalPenaltyYards');
  assert.equal(seasonDetails(missing, '251', 2026, CHECKED).penalties.team, null);
  assert.deepEqual(seasonDetails(missing, '251', 2026, CHECKED).penalties.opponents, { count: 81, yards: 702 });
  for (const bad of [-1, .5, NaN, Infinity, '7', 10_001]) {
    const raw = structuredClone(PEN_TEXAS); penaltyStat(raw, 'totalPenalties').value = bad;
    assert.equal(seasonDetails(raw, '251', 2026, CHECKED).penalties.team, null);
    assert.deepEqual(seasonDetails(raw, '251', 2026, CHECKED).penalties.opponents, { count: 81, yards: 702 });
  }
  const conflicting = structuredClone(PEN_TEXAS); penaltyStat(conflicting, 'totalPenaltiesYards').displayValue = '77-717';
  assert.equal(seasonDetails(conflicting, '251', 2026, CHECKED).penalties.team, null);
  const noCorroborator = structuredClone(PEN_TEXAS); penaltyCategory(noCorroborator).stats = penaltyCategory(noCorroborator).stats.filter(s => s.name !== 'totalPenaltiesYards');
  assert.deepEqual(seasonDetails(noCorroborator, '251', 2026, CHECKED).penalties.team, { count: 77, yards: 718 });
  const zero = structuredClone(PEN_TEXAS); for (const n of ['totalPenalties', 'totalPenaltyYards']) Object.assign(penaltyStat(zero, n), { value: 0, displayValue: '0' }); penaltyStat(zero, 'totalPenaltiesYards').displayValue = '0-0';
  assert.deepEqual(seasonDetails(zero, '251', 2026, CHECKED).penalties.team, { count: 0, yards: 0 });
});
test('genuine November28 fourth-down projections match both current ESPN team samples', () => {
  const texas = seasonDetails(fourthFixture('texas'), '251', 2026, '2026-11-28T17:53:27.647Z');
  const unc = seasonDetails(fourthFixture('unc'), '153', 2026, '2026-11-28T17:53:27.767Z');
  assert.deepEqual(texas.fourthDown, { offense: { converted: 10, attempted: 16 }, allowed: { converted: 13, attempted: 27 } });
  assert.deepEqual(unc.fourthDown, { offense: { converted: 11, attempted: 19 }, allowed: { converted: 14, attempted: 32 } });
  assert.deepEqual(texas.thirdDown, { offense: { converted: 69, attempted: 169 }, allowed: { converted: 59, attempted: 183 } });
  assert.deepEqual(unc.thirdDown, { offense: { converted: 66, attempted: 142 }, allowed: { converted: 70, attempted: 159 } });
});
test('SYNTHETIC wrong status/team/source year/requested year/type rejects only optional detail', () => {
  for (const change of [r => r.status = 'error', r => r.team.id = '251', r => r.season.year = 2025, r => r.requestedSeason.year = 2025, r => r.season.type = 3, r => r.requestedSeason.type = 3]) {
    const raw = structuredClone(UNC); change(raw); assert.equal(seasonDetails(raw, '153', 2026, CHECKED), null);
  }
});
test('SYNTHETIC missing counterpart preserves scoped own count; conflicting or malformed supplied reciprocal withholds only affected field', () => {
  const missing = structuredClone(UNC);
  category(missing, 'passing', true).stats = category(missing, 'passing', true).stats.filter(s => s.name !== 'sacks');
  assert.equal(seasonDetails(missing, '153', 2026, CHECKED).sacksMade, 19);
  const conflict = structuredClone(UNC); Object.assign(stat(conflict, 'passing', 'sacks', true), { value: 20, displayValue: '20' });
  const d = seasonDetails(conflict, '153', 2026, CHECKED);
  assert.equal(d.sacksMade, null); assert.equal(d.sacksAllowed, 26); assert.deepEqual(d.thirdDown.offense, { converted: 58, attempted: 125 });
  stat(conflict, 'passing', 'sacks', true).value = null;
  assert.equal(seasonDetails(conflict, '153', 2026, CHECKED).sacksMade, null);
});
test('SYNTHETIC malformed count/display/category/stat duplicates fail independently and legitimate zero survives', () => {
  for (const bad of [-1, .5, NaN, Infinity, '7', 10_001]) {
    const raw = structuredClone(UNC); stat(raw, 'passing', 'interceptions').value = bad;
    const d = seasonDetails(raw, '153', 2026, CHECKED); assert.equal(d.interceptionsThrown, null); assert.equal(d.sacksMade, 19);
  }
  const raw = structuredClone(UNC); stat(raw, 'passing', 'interceptions').displayValue = '8';
  assert.equal(seasonDetails(raw, '153', 2026, CHECKED).interceptionsThrown, null);
  const duplicate = structuredClone(UNC); category(duplicate, 'passing').stats.push({ ...stat(duplicate, 'passing', 'interceptions') });
  assert.equal(seasonDetails(duplicate, '153', 2026, CHECKED).interceptionsThrown, 7);
  category(duplicate, 'passing').stats.at(-1).value = 8;
  assert.equal(seasonDetails(duplicate, '153', 2026, CHECKED).interceptionsThrown, null);
  const duplicateCategory = structuredClone(UNC); categories(duplicateCategory).push(structuredClone(category(duplicateCategory, 'defensive')));
  assert.equal(seasonDetails(duplicateCategory, '153', 2026, CHECKED).sacksMade, null);
  const zero = structuredClone(UNC);
  for (const [cat, opponent] of [['defensiveInterceptions', false], ['passing', true]]) Object.assign(stat(zero, cat, 'interceptions', opponent), { value: 0, displayValue: '0' });
  assert.equal(seasonDetails(zero, '153', 2026, CHECKED).interceptionsMade, 0);
});
test('SYNTHETIC conversion arithmetic and supplied percent disagreement fail by side; zero attempts retain counts, not a rate', () => {
  const invalid = structuredClone(UNC); Object.assign(stat(invalid, 'miscellaneous', 'thirdDownConvs'), { value: 126, displayValue: '126' });
  const a = seasonDetails(invalid, '153', 2026, CHECKED); assert.equal(a.thirdDown.offense, null); assert.deepEqual(a.thirdDown.allowed, { converted: 65, attempted: 149 });
  for (const n of [60, -1, 101, NaN]) {
    const raw = structuredClone(UNC); Object.assign(stat(raw, 'miscellaneous', 'thirdDownConvPct'), { value: n, displayValue: String(n) });
    assert.equal(seasonDetails(raw, '153', 2026, CHECKED).thirdDown.offense, null);
  }
  const missingPercent = structuredClone(UNC); category(missingPercent, 'miscellaneous').stats = category(missingPercent, 'miscellaneous').stats.filter(s => s.name !== 'thirdDownConvPct');
  assert.deepEqual(seasonDetails(missingPercent, '153', 2026, CHECKED).thirdDown.offense, { converted: 58, attempted: 125 });
  const zero = structuredClone(UNC);
  for (const name of ['thirdDownConvs', 'thirdDownAttempts', 'thirdDownConvPct']) Object.assign(stat(zero, 'miscellaneous', name), { value: 0, displayValue: '0' });
  assert.deepEqual(seasonDetails(zero, '153', 2026, CHECKED).thirdDown.offense, { converted: 0, attempted: 0 });
});
test('SYNTHETIC fourth-down malformed, absent and zero-attempt values remain independent by side', () => {
  const raw = structuredClone(fourthFixture('texas'));
  Object.assign(stat(raw, 'miscellaneous', 'fourthDownConvs'), { value: 17, displayValue: '17' });
  const badOffense = seasonDetails(raw, '251', 2026, CHECKED).fourthDown;
  assert.equal(badOffense.offense, null); assert.deepEqual(badOffense.allowed, { converted: 13, attempted: 27 });
  const missingAttempt = structuredClone(fourthFixture('texas'));
  category(missingAttempt, 'miscellaneous').stats = category(missingAttempt, 'miscellaneous').stats.filter(s => s.name !== 'fourthDownAttempts');
  assert.equal(seasonDetails(missingAttempt, '251', 2026, CHECKED).fourthDown.offense, null);
  const zero = structuredClone(fourthFixture('texas'));
  for (const name of ['fourthDownConvs', 'fourthDownAttempts', 'fourthDownConvPct']) Object.assign(stat(zero, 'miscellaneous', name), { value: 0, displayValue: '0' });
  assert.deepEqual(seasonDetails(zero, '251', 2026, CHECKED).fourthDown.offense, { converted: 0, attempted: 0 });
});
test('client validates optional detail independently by identity and field without discarding original v1 season', () => {
  // SYNTHETIC transport envelope: genuine new detail with a deliberately empty complete schedule.
  const details = seasonDetails(UNC, '153', 2026, CHECKED);
  const base = { v: 1, team: { id: '153', name: 'North Carolina Tar Heels', shortName: 'North Carolina', abbreviation: 'UNC', logo: null }, season: { year: 2026 }, record: '5-5', stats: null, regular: { status: 'complete', entries: [] }, postseason: { status: 'complete', entries: [] }, checkedAt: CHECKED };
  assert.equal(parseTeamSeason(base, '153').details, null, 'old v1 response remains usable');
  for (const invalid of [null, [], 'wrong', { ...details, year: 2025 }, { ...details, seasonType: 3 }, { ...details, checkedAt: 'unknown' }]) {
    const parsed = parseTeamSeason({ ...base, details: invalid }, '153'); assert.equal(parsed.record, '5-5'); assert.equal(parsed.details, null);
  }
  assert.deepEqual(parseTeamSeason({ ...base, details }, '153').details, details);
  const oldDetail = { ...details }; delete oldDetail.fourthDown;
  const oldParsed = parseTeamSeason({ ...base, details: oldDetail }, '153').details;
  assert.deepEqual(oldParsed.fourthDown, { offense: null, allowed: null }, 'previous detail payloads remain readable');
  const invalid = structuredClone(details); invalid.sacksMade = -1; invalid.interceptionsMade = '7'; invalid.thirdDown.offense.converted = 126;
  const d = parseTeamSeason({ ...base, details: invalid }, '153').details;
  assert.equal(d.sacksMade, null); assert.equal(d.interceptionsMade, null); assert.equal(d.thirdDown.offense, null); assert.equal(d.sacksAllowed, 26); assert.deepEqual(d.thirdDown.allowed, { converted: 65, attempted: 149 });
  assert.equal(parseSeasonDetails({}, 2026), null);
});
