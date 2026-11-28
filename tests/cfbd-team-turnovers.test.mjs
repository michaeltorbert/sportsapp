import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundle} from './helpers.mjs';
const tov=await bundle('lib/cfbd-team-turnovers.ts'),rank=await bundle('lib/cfbd-team-rankings.ts'),leader=await bundle('lib/cfbd-season-leaders.ts'),shared=await bundle('lib/cfbd-source-state.ts');
const {RANKING_KEYS,parseSeasonRankings,parseTurnovers,turnoverGate,turnoverDeadline}=await bundle('lib/team-season.ts');
const {createTeamSeasonService,teamScheduleUrl,teamStatsUrl}=await bundle('lib/team-season-server.ts');
// The exact 1.28.0 rankings parser (verbatim fixture), as in tests/cfbd-team-rankings.test.mjs.
const legacy=await (async()=>{const {build}=await import('esbuild');const {fileURLToPath}=await import('node:url');const out=await build({stdin:{contents:readFileSync(new URL('./fixtures/legacy-ranking-parser-1.28.0.ts.txt',import.meta.url),'utf8'),resolveDir:fileURLToPath(new URL('..',import.meta.url)),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);})();

// Genuine CFBD 2026 values and completed regular-season game IDs/start times for North Carolina (153) and Texas (251),
// copied field-for-field from the reviewed November 28 source capture. Every other member, opponent, score, yardage
// row, mascot text and timestamp below is SYNTHETIC and exists only so the national joins can run.
const SOURCE={
 153:{school:'North Carolina',mascot:'Tar Heels',stats:{fumblesLost:8,fumblesLostOpponent:4,games:12,interceptions:9,interceptionsOpponent:10,passesIntercepted:10,passesInterceptedOpponent:9,turnovers:17,turnoversOpponent:14},
  games:[[401858218,'2026-09-12T16:00:00.000Z'],[401858275,'2026-10-24T23:30:00.000Z'],[401858292,'2026-11-07T17:00:00.000Z'],[401858250,'2026-10-03T16:00:00.000Z'],[401856766,'2026-08-29T16:00:00.000Z'],[401858229,'2026-09-19T16:00:00.000Z'],[401858313,'2026-11-28T17:00:00.000Z'],[401858266,'2026-10-17T19:30:00.000Z'],[401858298,'2026-11-15T00:00:00.000Z'],[401858256,'2026-10-10T16:00:00.000Z'],[401858305,'2026-11-21T17:30:00.000Z'],[401858282,'2026-10-31T23:30:00.000Z']]},
 251:{school:'Texas',mascot:'Longhorns',stats:{fumblesLost:7,fumblesLostOpponent:6,games:12,interceptions:11,interceptionsOpponent:11,passesIntercepted:11,passesInterceptedOpponent:11,turnovers:18,turnoversOpponent:17},
  games:[[401856717,'2026-10-10T19:30:00.000Z'],[401856732,'2026-10-24T23:30:00.000Z'],[401856743,'2026-11-07T17:00:00.000Z'],[401856885,'2026-11-15T00:30:00.000Z'],[401856755,'2026-11-21T20:30:00.000Z'],[401856667,'2026-09-05T19:30:00.000Z'],[401856756,'2026-11-28T00:30:00.000Z'],[401856682,'2026-09-12T23:30:00.000Z'],[401856693,'2026-09-20T00:00:00.000Z'],[401856737,'2026-10-31T23:30:00.000Z'],[401856704,'2026-09-26T16:00:00.000Z'],[401856724,'2026-10-17T16:00:00.000Z']]},
};
const GEN='2026-11-28T22:00:00.000Z',ACQ='2026-11-28T22:00:04.000Z',T=Date.parse(GEN),HOUR=3600000,DAY=86400000;
const NOV30=Date.parse('2026-11-30T12:00:00.000Z'),DEC1=Date.parse('2026-12-01T05:00:00.000Z');
const CANARY='PRIVATE_KEY_HEADER_BODY_URL_ERROR_CANARY';
const SYNTHETIC_STATS={games:1,turnovers:2,interceptions:1,fumblesLost:1,passesInterceptedOpponent:1,turnoversOpponent:1,interceptionsOpponent:1,fumblesLostOpponent:0,passesIntercepted:1};
function world(){
 const ids=[],rows=[],games=[],turnovers=[];let opponent=700000,gameId=900000000;
 const add=(id,school,mascot,stats,list)=>{
  ids.push({id,school,mascot,classification:'fbs'});
  for(const k of ['games',...RANKING_KEYS])rows.push({season:2026,team:school,statName:k,statValue:k==='games'?list.length:3000+id%97});
  for(const [gid,start] of list)games.push({id:gid,season:2026,seasonType:'regular',completed:true,startDate:start,startTimeTBD:false,homeId:id,homeTeam:school,homeClassification:'fbs',homePoints:24,awayId:opponent,awayTeam:`Synthetic FCS ${opponent++}`,awayClassification:'fcs',awayPoints:17});
  for(const [statName,statValue] of Object.entries(stats))turnovers.push({season:2026,team:school,conference:'Synthetic',statName,statValue});
 };
 for(const id of [251,153])add(id,SOURCE[id].school,SOURCE[id].mascot,SOURCE[id].stats,SOURCE[id].games);
 for(let i=0;i<136;i++)add(10000+i,`Synthetic ${i}`,'Testers',SYNTHETIC_STATS,[[gameId++,'2026-11-21T17:00:00.000Z']]);
 return {ids,rows,games,turnovers};
}
const members=x=>x.ids.map(r=>({id:String(r.id),school:r.school}));
const derive=(x,gen=GEN,acq=ACQ)=>tov.createTurnovers(members(x),tov.turnoverSchedule(members(x),x.games),x.turnovers,gen,acq);
const idsOf=id=>SOURCE[id].games.map(([g])=>String(g)).sort();
const json=(body,headers={})=>new Response(JSON.stringify(body),{headers:{'content-type':'application/json',...headers}});
function storage(){const map=new Map(),ops=[];return{map,ops,async get(k){ops.push(['get',k]);return map.get(k)??null;},async put(k,v){ops.push(['put',k]);map.set(k,v);}};}
/** Fixed reads by exact URL. Only the games response carries the quota header unless a test says otherwise. */
function source(x,{remaining='100000',games,turnovers,others={}}={}){
 const calls=[],options=[];
 return {calls,options,fetcher:async(url,opts)=>{calls.push(url);options.push(opts);
  if(url===rank.RANKINGS_URLS[0])return json(x.ids,others);
  if(url===rank.RANKINGS_URLS[1])return json(x.rows,others);
  if(url===rank.RANKINGS_URLS[2])return games?games():json(x.games,remaining===null?{}:{'X-CallLimit-Remaining':remaining});
  if(url===tov.TURNOVERS_STATS_URL)return turnovers?turnovers():json(x.turnovers);
  throw Error('unexpected url');}};
}
async function diagnostics(run){const lines=[],original=console.warn;console.warn=line=>lines.push(JSON.parse(line));try{return {result:await run(),lines};}finally{console.warn=original;}}
const refresh=(kv,fetcher,t=T)=>diagnostics(()=>rank.refreshTeamRankings({SEASON_LEADERS_KV:kv,CFBD_API_KEY:CANARY},fetcher,()=>t));
const readTexas=(kv,t=T+60000)=>rank.readTeamRankings(kv,'251',2026,'Texas Longhorns','Texas',t);
const FOUR=()=>[...rank.RANKINGS_URLS,tov.TURNOVERS_STATS_URL];

test('fixed optional URL, allowlisted header name and the exact final UTC reserve (no other constant)',()=>{
 assert.equal(tov.TURNOVERS_STATS_URL,'https://api.collegefootballdata.com/stats/season?year=2026&classification=fbs&endWeek=99');
 assert.equal(tov.CALL_LIMIT_HEADER,'X-CallLimit-Remaining');
 const r=s=>tov.turnoverReserve(Date.parse(s));
 // D includes today. November 2026 keeps its reviewed 550 floor; everywhere else the base formula.
 assert.equal(r('2026-11-28T00:00:00.000Z'),550);assert.equal(r('2026-11-29T12:00:00.000Z'),550);assert.equal(r('2026-11-30T23:59:59.999Z'),550);
 assert.equal(r('2026-11-01T00:00:00.000Z'),992,'D=30: 400+48+14+50+480');
 assert.equal(r('2026-12-01T00:00:00.000Z'),1008,'D=31: 400+48+14+50+496');
 assert.equal(r('2026-12-30T00:00:00.000Z'),192,'D=2: 48+48+14+50+32');
 assert.equal(r('2026-12-31T23:00:00.000Z'),128,'D=1: 24+24+14+50+16');
 assert.equal(r('2027-02-01T00:00:00.000Z'),960,'D=28');
 assert.equal(r('2027-11-28T00:00:00.000Z'),232,'the floor is November 2026 only');
 assert.equal(tov.turnoverReserve(NaN),null);
 const admits=(n,s)=>tov.turnoverQuotaAdmits(n,Date.parse(s));
 for(const day of ['2026-11-28T22:00:00.000Z','2026-11-29T05:00:00.000Z','2026-11-30T17:00:00.000Z']){assert.equal(admits(551,day),true,day);assert.equal(admits(550,day),false,day);}
 assert.equal(admits(1009,'2026-12-01T05:00:00.000Z'),true);assert.equal(admits(1008,'2026-12-01T05:00:00.000Z'),false);
 assert.equal(admits(603,'2026-11-28T22:00:00.000Z'),true,'observed late-November remaining admits');
 assert.equal(admits(null,'2026-11-28T22:00:00.000Z'),false);assert.equal(tov.turnoverQuotaAdmits(100000,NaN),false);
 const text=readFileSync(new URL('../lib/cfbd-team-turnovers.ts',import.meta.url),'utf8');assert.ok(!/\b561\b/.test(text),'no superseded threshold');
});
test('quota header: unsigned bounded decimal only; anything else is unknown',()=>{
 for(const [raw,value] of [['603',603],['0',0],['00551',551],['100000000',100000000]])assert.equal(tov.parseCallLimit(raw),value,raw);
 for(const raw of [null,undefined,'','-1','+600','600.5','1e5','0x10','six hundred',' 600','600 ','1234567890','100000001',600,['600']])assert.equal(tov.parseCallLimit(raw),null,String(raw));
});

test('genuine Texas 18/17 and North Carolina 17/14 over exactly their 12 completed regular-season games',()=>{
 const r=derive(world());
 assert.deepEqual(r['251'],{basis:'regular-completed',year:2026,games:12,gameIds:idsOf(251),generatedAt:GEN,acquiredAt:ACQ,giveaways:{total:18,interceptions:11,fumblesLost:7},takeaways:{total:17,interceptions:11,fumblesLost:6}});
 assert.deepEqual(r['153'],{basis:'regular-completed',year:2026,games:12,gameIds:idsOf(153),generatedAt:GEN,acquiredAt:ACQ,giveaways:{total:17,interceptions:9,fumblesLost:8},takeaways:{total:14,interceptions:10,fumblesLost:4}});
 assert.equal(Object.values(r).filter(Boolean).length,138);
});
test('each side needs its explicit total = interceptions + fumbles lost and its reciprocal mirror; only the affected side is withheld',()=>{
 const set=(x,school,name,value)=>{x.turnovers.find(r=>r.team===school&&r.statName===name).statValue=value;};
 const drop=(x,school,name)=>{x.turnovers=x.turnovers.filter(r=>!(r.team===school&&r.statName===name));};
 // New Mexico State-style missing mirror: only takeaways are withheld.
 {const x=world();drop(x,'North Carolina','passesIntercepted');const r=derive(x)['153'];assert.equal(r.takeaways,null);assert.deepEqual(r.giveaways,{total:17,interceptions:9,fumblesLost:8});}
 {const x=world();set(x,'North Carolina','passesInterceptedOpponent',8);const r=derive(x)['153'];assert.equal(r.giveaways,null);assert.deepEqual(r.takeaways,{total:14,interceptions:10,fumblesLost:4});}
 {const x=world();set(x,'Texas','turnovers',19);const r=derive(x)['251'];assert.equal(r.giveaways,null);assert.deepEqual(r.takeaways,{total:17,interceptions:11,fumblesLost:6});}
 {const x=world();drop(x,'Texas','turnoversOpponent');const r=derive(x)['251'];assert.equal(r.takeaways,null,'no headline arithmetic guess');assert.ok(r.giveaways);}
 {const x=world();x.turnovers.push({...x.turnovers.find(r=>r.team==='Texas'&&r.statName==='fumblesLost')});assert.equal(derive(x)['251'].giveaways,null,'duplicate is unknown');}
 for(const bad of ['7',7.5,-1,null,true,1001]){const x=world();set(x,'Texas','fumblesLost',bad);const r=derive(x)['251'];assert.equal(r.giveaways,null,String(bad));assert.ok(r.takeaways,String(bad));}
 {const x=world();x.turnovers.find(r=>r.team==='Texas'&&r.statName==='interceptions').season=2025;assert.equal(derive(x)['251'].giveaways,null);}
 {const x=world();set(x,'Texas','turnovers',19);set(x,'Texas','turnoversOpponent',99);assert.equal(derive(x)['251'],null,'both sides unusable');assert.ok(derive(x)['153']);}
 {const x=world();for(const k of Object.keys(SYNTHETIC_STATS))if(k!=='games')set(x,'Synthetic 0',k,0);const z=derive(x)['10000'];assert.deepEqual([z.giveaways,z.takeaways],[{total:0,interceptions:0,fumblesLost:0},{total:0,interceptions:0,fumblesLost:0}],'genuine zero counts');}
 for(const games of [11,13,0,'12']){const x=world();set(x,'Texas','games',games);assert.equal(derive(x)['251'],null,`games ${games}`);}
 {const x=world();drop(x,'Texas','games');assert.equal(derive(x)['251'],null);}
});
test('identity/time race: every incomplete game needs a confirmed start after the actual read completion',()=>{
 const pending=(x,start,over={})=>{x.games.push({id:999000001,season:2026,seasonType:'regular',completed:false,startDate:start,startTimeTBD:false,homeId:251,homeTeam:'Texas',homeClassification:'fbs',homePoints:null,awayId:799999,awayTeam:'Synthetic FCS pending',awayClassification:'fcs',awayPoints:null,...over});return x;};
 const texas=x=>derive(x)['251'];
 assert.ok(texas(pending(world(),'2026-12-05T17:00:00.000Z')),'confirmed future kickoff');
 assert.ok(texas(pending(world(),'2026-12-05T17:00:00.000Z',{awayId:null,awayTeam:'TBD',awayClassification:null})),'unnamed future opponent');
 for(const [label,x] of [
  ['at completion',pending(world(),ACQ)],['before completion',pending(world(),'2026-11-28T21:00:00.000Z')],
  ['TBD time',pending(world(),'2026-12-05T17:00:00.000Z',{startTimeTBD:true})],['TBD missing',pending(world(),'2026-12-05T17:00:00.000Z',{startTimeTBD:undefined})],
  ['date null',pending(world(),null)],['date text',pending(world(),'soon')],
 ]){assert.equal(texas(x),null,label);assert.ok(derive(x)['153'],`${label}: other teams unaffected`);}
 // A game the games read saw incomplete but which completed before the stats read finished.
 {const x=world();Object.assign(x.games.find(g=>g.id===401856756),{completed:false,homePoints:null,awayPoints:null});assert.equal(texas(x),null);}
 {const x=world();x.games.find(g=>g.id===401856667).startDate='2026-11-29T00:00:00.000Z';assert.equal(texas(x),null,'completed after acquisition');}
 {const x=world();delete x.games.find(g=>g.id===401856667).startDate;assert.equal(texas(x),null,'completed without a date');}
 const throws={
  conflictingName:x=>pending(x,'2026-12-05T17:00:00.000Z',{homeTeam:'Texas A&M'}),
  memberNameOtherId:x=>pending(x,'2026-12-05T17:00:00.000Z',{awayTeam:'North Carolina'}),
  memberNotFbs:x=>pending(x,'2026-12-05T17:00:00.000Z',{homeClassification:'fcs'}),
  unknownFbs:x=>pending(x,'2026-12-05T17:00:00.000Z',{awayClassification:'fbs'}),
  duplicate:x=>x.games.push(structuredClone(x.games[0])),otherYear:x=>{x.games[0].season=2025;},postseason:x=>{x.games[0].seasonType='postseason';},
  completedText:x=>{x.games[0].completed='true';},row:x=>x.games.push(null),
 };
 for(const [label,change] of Object.entries(throws)){const x=world();change(x);assert.throws(()=>tov.turnoverSchedule(members(x),x.games),undefined,label);}
 const short=world();assert.throws(()=>tov.turnoverSchedule(members(short).slice(1),short.games));
 for(const [gen,acq] of [[GEN,'2026-11-28T21:59:59.999Z'],[GEN,'2026-11-28T22:10:00.001Z'],['2026-11-28T22:00:00Z',ACQ],[GEN,'not a time']])assert.throws(()=>derive(world(),gen,acq),undefined,`${gen} ${acq}`);
 for(const stats of [[],{},null])assert.throws(()=>{const x=world();x.turnovers=stats;derive(x);});
});
test('parser: same generation, canonical ordered stamps within the read window, age from acquisition; invalid is absent',()=>{
 const child=derive(world())['251'],at=Date.parse(ACQ);
 assert.deepEqual(parseTurnovers(structuredClone(child),GEN,at+1000),child);
 assert.ok(parseTurnovers(structuredClone(child),GEN,at+72*HOUR));assert.equal(parseTurnovers(child,GEN,at+72*HOUR+1),null);assert.equal(parseTurnovers(child,GEN,at-1),null);
 assert.equal(parseTurnovers(child,'2026-11-28T21:00:00.000Z',at),null,'another generation');
 for(const mutate of [c=>c.acquiredAt='2026-11-28T21:59:00.000Z',c=>c.acquiredAt='2026-11-28T22:10:00.001Z',c=>c.acquiredAt='2026-11-28T22:00:04Z',c=>c.games=11,c=>c.gameIds.push(c.gameIds[0]),
  c=>{c.gameIds[1]=c.gameIds[0];},c=>c.gameIds[0]='abc',c=>c.giveaways.total=19,c=>{c.giveaways=null;c.takeaways=null;},c=>c.basis='season',c=>c.year=2025,c=>c.takeaways.fumblesLost=-1,c=>delete c.giveaways])
 {const bad=structuredClone(child);mutate(bad);assert.equal(parseTurnovers(bad,GEN,at+1000),null,String(mutate));}
});

test('explicit high header on the exact games response: one fourth fixed read, then publication through the unchanged v1 key',async()=>{
 const x=world(),kv=storage(),s=source(x,{remaining:'603'});
 const {result,lines}=await refresh(kv,s.fetcher);
 assert.deepEqual(s.calls,FOUR(),'existing three reads first, then exactly one optional read');
 for(const o of s.options){assert.equal(o.redirect,'manual');assert.equal(o.headers.Authorization,`Bearer ${CANARY}`);assert.equal(o.headers.Accept,'application/json');assert.ok(o.signal);}
 assert.notEqual(s.options[3].signal,s.options[2].signal,'own operation timer');
 assert.deepEqual([result.status,result.scoring,result.turnovers,result.turnoverReason,result.turnoverDiagnostic],['refreshed','published','published',undefined,undefined]);
 assert.equal(lines.length,0);assert.ok(!JSON.stringify(result).includes(CANARY));
 assert.deepEqual(Object.keys(result.sourceTiming).sort(),['gamesMs','membershipMs','requestLimitMs','statsMs','totalMs'],'reviewed timing shape unchanged');
 const stored=kv.map.get(rank.RANKINGS_SNAPSHOT_KEY);assert.ok(stored.length<rank.RANKINGS_MAX_CHARS);assert.ok(!/calllimit|remaining|quota/i.test(stored),'quota metadata is never stored');
 const tex=await readTexas(kv),unc=await rank.readTeamRankings(kv,'153',2026,'North Carolina Tar Heels','North Carolina',T+60000);
 assert.deepEqual([tex.turnovers.giveaways.total,tex.turnovers.takeaways.total,unc.turnovers.giveaways.total,unc.turnovers.takeaways.total],[18,17,17,14]);
 assert.equal(tex.turnovers.generatedAt,tex.checkedAt);assert.equal(tex.turnovers.acquiredAt,new Date(T).toISOString());assert.deepEqual(tex.turnovers.gameIds,idsOf(251));
 assert.ok(tex.scoring,'scoring child kept');
 assert.equal((await rank.refreshTeamRankings({SEASON_LEADERS_KV:kv,CFBD_API_KEY:CANARY},s.fetcher,()=>T)).status,'skipped');assert.equal(s.calls.length,4,'consumed slot: no further reads');
});
test('compatibility: legacy 1.28.0 and current parsers read turnover-bearing generations; invalid child leaves the legacy shape',async()=>{
 const x=world(),kv=storage();await refresh(kv,source(x).fetcher);
 const fresh=JSON.parse(kv.map.get(rank.RANKINGS_SNAPSHOT_KEY)).teams['251'].rankings;assert.ok(fresh.turnovers&&fresh.scoring);
 const at=T+60000,current=parseSeasonRankings(structuredClone(fresh),2026,at),old=legacy.parseSeasonRankings(structuredClone(fresh),2026,at);
 const {scoring,turnovers,...rest}=current;assert.ok(scoring&&turnovers);assert.deepEqual(old,rest);
 const bad=structuredClone(fresh);bad.turnovers.games=99;const read=parseSeasonRankings(bad,2026,at);
 assert.equal('turnovers' in read,false);const {turnovers:none,...same}=current;assert.deepEqual(read,same);
 const absent=structuredClone(fresh);delete absent.turnovers;assert.equal('turnovers' in parseSeasonRankings(absent,2026,at),false);
 const nulled=structuredClone(fresh);nulled.turnovers=null;assert.equal('turnovers' in parseSeasonRankings(nulled,2026,at),false);
 assert.equal(none.games,12);
});
test('missing, malformed, low or wrongly placed quota header: unchanged three-request cadence, turnovers unavailable, no log line',async()=>{
 const cases=[
  ['missing',{remaining:null},T,'quota-unknown'],['empty',{remaining:''},T,'quota-unknown'],['signed',{remaining:'+600'},T,'quota-unknown'],['negative',{remaining:'-1'},T,'quota-unknown'],
  ['fraction',{remaining:'600.5'},T,'quota-unknown'],['exponent',{remaining:'1e5'},T,'quota-unknown'],['words',{remaining:'many'},T,'quota-unknown'],['too long',{remaining:'1234567890'},T,'quota-unknown'],
  ['other responses only',{remaining:null,others:{'X-CallLimit-Remaining':'100000'}},T,'quota-unknown'],
  ['Nov28 floor',{remaining:'550'},T,'quota-low'],['Nov30 floor',{remaining:'550'},NOV30,'quota-low'],['Dec1 1008',{remaining:'1008'},DEC1,'quota-low'],
 ];
 for(const [label,opts,t,reason] of cases){
  const x=world(),kv=storage(),s=source(x,opts),{result,lines}=await refresh(kv,s.fetcher,t);
  assert.deepEqual(s.calls,rank.RANKINGS_URLS,label);assert.deepEqual([result.status,result.scoring,result.turnovers,result.turnoverReason],['refreshed','published','unavailable',reason],label);
  assert.equal(result.turnoverDiagnostic,undefined,label);assert.equal(lines.length,0,label);
  const tex=await readTexas(kv,t+60000);assert.ok(tex.scoring,label);assert.equal('turnovers' in tex,false,label);
  assert.equal('turnovers' in JSON.parse(kv.map.get(rank.RANKINGS_SNAPSHOT_KEY)).teams['251'].rankings,false,label);
 }
 for(const [label,remaining,t] of [['Nov28 551','551',T],['Nov30 551','551',NOV30],['Dec1 1009','1009',DEC1]]){
  const x=world(),kv=storage(),s=source(x,{remaining}),{result}=await refresh(kv,s.fetcher,t);
  assert.deepEqual(s.calls,FOUR(),label);assert.equal(result.turnovers,'published',label);
 }
});
test('no admitted optional read without a valid published games generation or schedule',async()=>{
 // A failed games read may still carry the header: it is never used.
 {const x=world(),kv=storage(),s=source(x,{games:()=>new Response(JSON.stringify({private:CANARY}),{status:502,headers:{'content-type':'application/json','X-CallLimit-Remaining':'100000'}})});
  const {result,lines}=await refresh(kv,s.fetcher);assert.deepEqual(s.calls,rank.RANKINGS_URLS);
  assert.deepEqual([result.scoring,result.turnovers,result.turnoverReason],['unavailable','unavailable','games-unavailable']);
  assert.deepEqual(lines.map(l=>l.event),['team_rankings_scoring_unavailable'],'only the existing scoring line');}
 // An incomplete row scoring ignores but whose identity conflicts makes the schedule unusable.
 {const x=world();x.games.push({id:999000002,season:2026,seasonType:'regular',completed:false,startDate:'2026-12-05T17:00:00.000Z',startTimeTBD:false,homeId:251,homeTeam:'Texas A&M',homeClassification:'fbs',awayId:799998,awayTeam:'Synthetic FCS pending',awayClassification:'fcs'});
  const kv=storage(),s=source(x),{result,lines}=await refresh(kv,s.fetcher);assert.deepEqual(s.calls,rank.RANKINGS_URLS);
  assert.deepEqual([result.scoring,result.turnovers,result.turnoverReason],['published','unavailable','schedule-invalid']);assert.equal(lines.length,0);}
});
test('SYNTHETIC non-denial optional failures publish rankings and scoring without turnovers and one fixed safe line',async()=>{
 const cases={
  http:[()=>new Response(JSON.stringify({private:CANARY}),{status:502,headers:{'content-type':'application/json',private:CANARY}}),{stage:'turnovers',reason:'source-response',httpStatus:502}],
  transport:[()=>{throw Error(CANARY);},{stage:'turnovers',reason:'source-transport'}],
  json:[()=>new Response('{'+CANARY,{headers:{'content-type':'application/json'}}),{stage:'turnovers',reason:'source-json',httpStatus:200}],
  contentType:[()=>new Response(CANARY,{headers:{'content-type':'text/plain'}}),{stage:'turnovers',reason:'source-content-type',httpStatus:200}],
  size:[()=>new Response(CANARY,{headers:{'content-type':'application/json','content-length':'8000001'}}),{stage:'turnovers',reason:'source-size',httpStatus:200}],
  object:[()=>json({private:CANARY}),{stage:'turnover-validation',reason:'turnovers-invalid'}],
  empty:[()=>json([]),{stage:'turnover-validation',reason:'turnovers-invalid'}],
  unrelated:[()=>json([{season:2026,team:CANARY,statName:'turnovers',statValue:1}]),{stage:'turnover-validation',reason:'turnovers-invalid'}],
 };
 for(const [label,[answer,expected]] of Object.entries(cases)){
  const x=world(),kv=storage();kv.map.set(rank.RANKINGS_SNAPSHOT_KEY,'last-good');const s=source(x,{turnovers:answer});
  const {result,lines}=await refresh(kv,s.fetcher);
  assert.deepEqual(s.calls,FOUR(),label);assert.deepEqual([result.status,result.scoring,result.turnovers,result.turnoverReason],['refreshed','published','unavailable','turnovers-failed'],label);
  assert.deepEqual(result.turnoverDiagnostic,expected,label);assert.equal(result.diagnostic,undefined,label);
  assert.equal(lines.length,1,label);assert.deepEqual(Object.keys(lines[0]).sort(),['event','turnoverDiagnostic'],label);assert.equal(lines[0].event,'team_rankings_turnovers_unavailable');assert.deepEqual(lines[0].turnoverDiagnostic,expected);
  assert.ok(!JSON.stringify([result,lines]).includes(CANARY),label);
  const stored=kv.map.get(rank.RANKINGS_SNAPSHOT_KEY);assert.notEqual(stored,'last-good');assert.equal('turnovers' in JSON.parse(stored).teams['251'].rankings,false,label);
  const tex=await readTexas(kv);assert.ok(tex.scoring&&tex.metrics.totalYards,label);assert.equal('turnovers' in tex,false,label);
  assert.equal(kv.map.has(shared.COMMON_CFBD_BLOCK),false,label);
 }
});
test('SYNTHETIC actual denial on the optional read persists the shared block, keeps the prior generation and stops later products',async()=>{
 const denials={401:()=>new Response('',{status:401}),403:()=>new Response('',{status:403,headers:{'content-type':'text/html'}}),429:()=>new Response('',{status:429}),302:()=>new Response('',{status:302}),
  html200:()=>new Response('<html>'+CANARY,{headers:{'content-type':'application/json'}}),challenge:()=>new Response('[]',{headers:{'content-type':'application/json','cf-mitigated':'challenge'}})};
 for(const [label,answer] of Object.entries(denials)){
  const x=world(),kv=storage();kv.map.set(rank.RANKINGS_SNAPSHOT_KEY,'last-good');const s=source(x,{turnovers:answer});
  const {result,lines}=await refresh(kv,s.fetcher);
  assert.deepEqual([result.status,result.reason],['blocked','source-blocked'],label);assert.equal(result.diagnostic.stage,'turnovers',label);assert.equal(result.diagnostic.reason,'source-blocked',label);
  assert.equal(result.turnovers,undefined);assert.equal(result.scoring,undefined);
  assert.equal(kv.map.get(rank.RANKINGS_SNAPSHOT_KEY),'last-good',label);assert.ok(kv.map.has(shared.COMMON_CFBD_BLOCK),label);assert.equal(s.calls.length,4,label);
  assert.equal(lines.length,1);assert.equal(lines[0].event,'team_rankings_refresh_failed');assert.ok(!JSON.stringify([result,lines]).includes(CANARY));
  assert.equal((await leader.refreshSeasonLeaders({SEASON_LEADERS_KV:kv,CFBD_API_KEY:CANARY},s.fetcher,()=>T)).status,'blocked');assert.equal(s.calls.length,4,'no further source egress');
 }
 for(const status of [401,403,429,302]){const x=world(),kv=storage(),{result}=await refresh(kv,source(x,{turnovers:()=>new Response('',{status})}).fetcher);assert.equal(result.diagnostic.httpStatus,status);}
 // Failed block persistence still stops the Worker and writes nothing from this generation.
 const x=world(),kv=storage(),put=kv.put.bind(kv);kv.map.set(rank.RANKINGS_SNAPSHOT_KEY,'last-good');kv.put=async(k,v)=>{if(k===shared.COMMON_CFBD_BLOCK)throw Error(CANARY);return put(k,v);};
 const {result}=await refresh(kv,source(x,{turnovers:()=>new Response('',{status:403})}).fetcher);
 assert.deepEqual([result.status,result.reason],['failed','storage-unavailable']);assert.deepEqual(result.diagnostic,{stage:'block-write',reason:'storage-unavailable',sourceBlocked:true,httpStatus:403});assert.equal(kv.map.get(rank.RANKINGS_SNAPSHOT_KEY),'last-good');
});
test('global character bound: the child is appended only while the whole stays within it, otherwise the accepted generation stands',()=>{
 const x=world(),snapshot=rank.createRankingsSnapshot(x.ids,x.rows,GEN),byTeam=derive(x);
 const plain=JSON.stringify(snapshot),full=tov.appendTurnovers(snapshot,byTeam,rank.RANKINGS_MAX_CHARS);
 assert.ok(full&&full.length>plain.length);assert.deepEqual(JSON.parse(full).teams['251'].rankings.turnovers,byTeam['251']);
 assert.equal(tov.appendTurnovers(snapshot,byTeam,full.length),full,'exact bound is allowed');assert.equal(tov.appendTurnovers(snapshot,byTeam,full.length-1),null);
 assert.equal(JSON.stringify(snapshot),plain,'input generation never mutated');
});
test('authenticated operator responses keep the reviewed schema while turnovers publish internally',async()=>{
 const x=world(),kv=storage(),s=source(x),env={SEASON_LEADERS_KV:kv,CFBD_API_KEY:CANARY,CFBD_REFRESH_TOKEN:'admin-fixture'};
 const response=await diagnostics(()=>rank.handleRankingsRefresh(new Request('https://owned.test/api/internal/team-rankings-refresh',{method:'POST',headers:{Authorization:'Bearer admin-fixture'}}),env,s.fetcher));
 const body=await response.result.json();assert.equal(response.result.status,200);assert.equal(body.status,'refreshed');assert.deepEqual(s.calls,FOUR());
 assert.ok(Object.keys(body).every(k=>['status','checkedAt','teams','sourceTiming','scoring','scoringDiagnostic','attempt','admission'].includes(k)),Object.keys(body).join());
 assert.ok(!JSON.stringify(body).includes('100000')&&!JSON.stringify(body).includes(CANARY));
});

// ---- Response/render gate. The normalized Texas season is genuine; every state projection below is SYNTHETIC. ----
const TEXAS=JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-texas-2026-normalized.json',import.meta.url),'utf8'));
const NOWG=Date.parse('2026-11-28T22:30:00.000Z');
const finalized=(season,checkedAt=new Date(NOWG-60000).toISOString())=>{const s=structuredClone(season);s.checkedAt=checkedAt;for(const e of s.regular.entries)Object.assign(e.game,{state:'final',started:true,status:'Final'});return s;};
const texasChild=(over={})=>({basis:'regular-completed',year:2026,games:12,gameIds:TEXAS.regular.entries.map(e=>e.game.id).sort(),generatedAt:GEN,acquiredAt:ACQ,giveaways:{total:18,interceptions:11,fumblesLost:7},takeaways:{total:17,interceptions:11,fumblesLost:6},...over});
test('gate compares exact final IDs on every supplied schedule and withholds active, overdue or unconfirmed regular games',()=>{
 const s=finalized(TEXAS),child=texasChild();
 assert.deepEqual(turnoverGate(child,[s],NOWG),{shown:true,through:'2026-11-28T00:30:00.000Z',stale:false});
 assert.deepEqual(turnoverGate(child,[s,null],NOWG),turnoverGate(child,[s],NOWG));
 assert.deepEqual(turnoverGate(null,[s],NOWG),{shown:false,reason:'unavailable'});
 assert.deepEqual(turnoverGate(child,[],NOWG),{shown:false,reason:'schedule'});
 assert.deepEqual(turnoverGate(texasChild({gameIds:child.gameIds.slice(1),games:11}),[s],NOWG),{shown:false,reason:'schedule'},'an extra final');
 const missing=finalized(TEXAS);missing.regular.entries[0].game.state='other';missing.regular.entries[0].game.started=false;
 assert.deepEqual(turnoverGate(child,[missing],NOWG),{shown:false,reason:'active'},'called-off or unknown state');
 const withUpcoming=(start,over={})=>{const u=finalized(TEXAS),e=u.regular.entries.at(-1);Object.assign(e.game,{state:'upcoming',started:false,status:'Scheduled',date:new Date(start).toISOString(),timeValid:true,...over});return {season:u,child:texasChild({gameIds:child.gameIds.filter(id=>id!==e.game.id),games:11})};};
 {const {season,child:c}=withUpcoming(NOWG+600000);assert.equal(turnoverGate(c,[season],NOWG).shown,true);assert.equal(turnoverDeadline(c,[season],NOWG),NOWG+600000);
  assert.deepEqual(turnoverGate(c,[season],NOWG+600000),{shown:false,reason:'active'},'kickoff reached');}
 {const {season,child:c}=withUpcoming(NOWG-1);assert.deepEqual(turnoverGate(c,[season],NOWG),{shown:false,reason:'active'},'overdue upcoming copy');}
 {const {season,child:c}=withUpcoming(NOWG+600000,{timeValid:false});assert.deepEqual(turnoverGate(c,[season],NOWG),{shown:false,reason:'active'},'unconfirmed time');}
 {const {season,child:c}=withUpcoming(NOWG+600000,{state:'live',started:true});assert.deepEqual(turnoverGate(c,[season],NOWG),{shown:false,reason:'active'});}
 // Board-merged copy shows a live game while the raw schedule is final: either schedule can withhold.
 {const merged=finalized(TEXAS);Object.assign(merged.regular.entries[3].game,{state:'live',started:true});assert.deepEqual(turnoverGate(child,[merged,s],NOWG),{shown:false,reason:'active'});assert.deepEqual(turnoverGate(child,[s,merged],NOWG),{shown:false,reason:'active'});}
 {const u=finalized(TEXAS);u.regular={status:'unavailable'};assert.deepEqual(turnoverGate(child,[u],NOWG),{shown:false,reason:'schedule'});}
 assert.deepEqual(turnoverGate(child,[finalized(TEXAS,new Date(NOWG-1800001).toISOString())],NOWG),{shown:false,reason:'schedule'},'schedule too old');
 assert.equal(turnoverGate(child,[finalized(TEXAS,new Date(NOWG-1800000).toISOString())],NOWG).shown,true);
 // A postseason kickoff, live game or final never withholds regular-season turnovers.
 {const p=finalized(TEXAS),e=structuredClone(p.regular.entries[0]);e.seasonType=3;Object.assign(e.game,{id:'401999999',state:'live',started:true});p.postseason={status:'complete',entries:[e]};assert.equal(turnoverGate(child,[p],NOWG).shown,true);}
 const acquired=Date.parse(ACQ);
 assert.equal(turnoverGate(child,[finalized(TEXAS,new Date(acquired+DAY).toISOString())],acquired+DAY+1).stale,true);
 assert.deepEqual(turnoverGate(child,[finalized(TEXAS,new Date(acquired+3*DAY).toISOString())],acquired+3*DAY+1),{shown:false,reason:'unavailable'},'expired acquisition');
 assert.equal(turnoverDeadline(child,[s],NOWG),Date.parse(s.checkedAt)+1800001,'next: schedule age');
 assert.equal(turnoverDeadline(null,[s],NOWG),null);
});
// The genuine UNC ESPN capture (fixtures/espn-team-season-unc-2026.json): six finals, later games scheduled, four with unconfirmed times.
const UNC=JSON.parse(readFileSync(new URL('./fixtures/espn-team-season-unc-2026.json',import.meta.url),'utf8'));
const UNC_FINALS=['401856766','401858218','401858229','401858250','401858256','401858266'];
function uncService(nowIso,child,{confirmTimes=true}={}){
 const raw=structuredClone(UNC);if(confirmTimes)for(const e of raw.schedule.events){e.timeValid=true;for(const c of e.competitions)c.timeValid=true;} // SYNTHETIC confirmation
 const routes={[teamScheduleUrl('153')]:raw.schedule,[teamStatsUrl('153',2026)]:raw.stats},seen=[];
 const rankings={year:2026,games:6,population:138,checkedAt:child.generatedAt,stale:false,metrics:Object.fromEntries(RANKING_KEYS.map(k=>[k,null])),scoring:null,turnovers:child};
 const service=createTeamSeasonService(async url=>{seen.push(url);return routes[url]?json(routes[url]):new Response('{}',{status:503});},()=>Date.parse(nowIso),async()=>null,async()=>rankings);
 return {seen,get:()=>service.get('153')};
}
const uncChild=(over={})=>({basis:'regular-completed',year:2026,games:6,gameIds:[...UNC_FINALS].sort(),generatedAt:'2026-10-24T11:00:00.000Z',acquiredAt:'2026-10-24T11:00:04.000Z',giveaways:{total:5,interceptions:3,fumblesLost:2},takeaways:{total:4,interceptions:2,fumblesLost:2},...over}); // SYNTHETIC values
test('team API answers turnovers only for its own validated schedule; never a CFBD request per visit',async()=>{
 {const s=uncService('2026-10-24T12:00:00.000Z',uncChild()),r=await s.get();
  assert.equal(r.status,200);assert.deepEqual(r.season.regular.entries.filter(e=>e.game.state==='final').map(e=>e.game.id).sort(),[...UNC_FINALS].sort());
  assert.deepEqual(r.season.rankings.turnovers,uncChild());assert.ok(s.seen.every(u=>u.startsWith('https://site.api.espn.com/')),s.seen.join());}
 for(const [label,nowIso,child,opts] of [
  ['unconfirmed times in the genuine capture','2026-10-24T12:00:00.000Z',uncChild(),{confirmTimes:false}],
  ['overdue scheduled kickoff','2026-10-25T00:00:00.000Z',uncChild(),{}],
  ['missing final',  '2026-10-24T12:00:00.000Z',uncChild({games:5,gameIds:[...UNC_FINALS].sort().slice(1)}),{}],
  ['expired acquisition','2026-10-27T11:00:05.000Z',uncChild(),{}],
 ]){
  const s=uncService(nowIso,child,opts),r=await s.get();
  assert.equal(r.status,200,label);assert.equal('turnovers' in r.season.rankings,false,label);assert.equal(r.season.rankings.year,2026,label);assert.equal(r.season.rankings.games,6,label);
  assert.ok(s.seen.every(u=>!u.includes('collegefootballdata')),label);
 }
});
test('the public KV read path makes no provider request',async()=>{
 const x=world(),kv=storage();await refresh(kv,source(x).fetcher);kv.ops.length=0;const original=globalThis.fetch;let fetched=0;globalThis.fetch=async()=>{fetched++;throw Error('unexpected');};
 try{assert.ok((await readTexas(kv)).turnovers);}finally{globalThis.fetch=original;}
 assert.equal(fetched,0);assert.ok(kv.ops.every(o=>o[0]==='get'));
});
