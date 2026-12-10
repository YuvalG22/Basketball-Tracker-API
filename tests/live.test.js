import test from 'node:test';
import assert from 'node:assert/strict';
import { getGameStats, getLiveGames, heartbeat } from '../src/controllers/gamesController.js';
import { publicLiveGame } from '../src/liveSnapshot.js';

function response() { return { code: 200, set() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; } }; }
test('heartbeat anchors to server time and cannot overwrite scores or finish a game', async () => {
  let sql, args;
  const db = { async query(query, values) { if (query.startsWith('UPDATE')) { sql = query; args = values; return {rows: [{id: 'game'}]}; } return {rows: []}; }, release() {} };
  const res = response();
  await heartbeat({database: {connect: async () => db}, params: {gameId: 'game'}, body: {period: 2, remaining: 123, running: false, clientRevision: 7}}, res);
  assert.equal(res.body.accepted, true);
  assert.match(sql, /status='LIVE' AND client_revision=/);
  assert.doesNotMatch(sql, /SET.*team_score/);
  assert.equal(JSON.parse(args[1]).remaining, 123);
  assert.equal(JSON.parse(args[1]).at, args[2]);
  const invalid = response();
  await heartbeat({database: {connect: async () => db}, params: {gameId: 'game'}, body: {period: 1, remaining: -1, running: true, clientRevision: 7}}, invalid);
  assert.equal(invalid.code, 400);
});
test('public discovery includes zero-event games and hides internal clock payload', async () => {
  const game = {id:'game', status:'LIVE', live_clock:{period: 1, remaining:600, running:false, at:1000}, last_recorder_contact_at:1000};
  const res = response();
  await getLiveGames({database:{query: async sql => { assert.match(sql, /status='LIVE' AND NOT is_deleted/); return {rows:[game]}; }}},res,error=>{throw error;});
  assert.equal(res.body[0].clock_sec_remaining,600);
  assert.equal(res.body[0].live_clock,undefined);
  assert.equal(publicLiveGame({...game,status:'FINISHED',clock_sec_remaining:0}).clock_sec_remaining,0);
});

test('heartbeat publishes recorder possession, preserves omitted legacy fields and rejects invalid teams', async () => {
  const updates = [];
  const db = { async query(sql, args) { if (sql.startsWith('UPDATE')) { updates.push({sql,args}); return {rows:[{id:'game'}]}; } return {rows:[]}; }, release() {} };
  const request = possession => ({database:{connect:async()=>db},params:{gameId:'game'},body:{period:1,remaining:500,running:false,clientRevision:7,...possession}});
  for (const team of ['team','opponent',null]) {
    const res=response(); await heartbeat(request({possession:team}),res);
    assert.equal(res.body.accepted,true);
    assert.deepEqual(updates.at(-1).args.slice(5,7),[true,team]);
    assert.match(updates.at(-1).sql,/client_revision=\$4/);
    assert.equal(publicLiveGame({status:'LIVE',possession:team}).possession,team);
  }
  await heartbeat(request({}),response());
  assert.deepEqual(updates.at(-1).args.slice(5,7),[false,null]);
  await heartbeat(request({possessionRecorded:true}),response());
  assert.deepEqual(updates.at(-1).args.slice(5,7),[true,null], 'Gson omits null possession but the snapshot marker clears it');
  const count=updates.length,res=response();
  await heartbeat(request({possession:'home'}),res);
  assert.equal(res.code,400); assert.equal(updates.length,count);
});
test('15 viewers receive coherent summaries; cache avoids repeated aggregation', async () => {
  const queries = [];
  const game = {id:'game',status:'LIVE', team_score:2,opponent_score:0, live_clock:null};
  const connection = {async query(sql) {
    queries.push(sql);
    if (sql.includes('FROM games g')) return {rows:[game]};
    return {rows:[]};
  },release(){}};
  const database = {connect: async () => connection};
  for (let viewer=0;viewer<15;viewer++) {
    const res = response(); await getGameStats({database,params:{gameId:'game'}},res);
    assert.equal(res.code,200); assert.equal(res.body.game.team_score,2);
    assert.deepEqual(res.body.events,[]);
  }
  assert.equal(queries.filter(sql=>sql.includes('FROM games g')).length,1);
  assert.match(queries[0], /REPEATABLE READ READ ONLY/);
  assert.equal(queries.at(-1),'COMMIT');
});

test('live foul state publishes setup and every attempt, clears explicitly and validates before writing', async () => {
  const updates = [];
  const db = {async query(sql, args) { if (sql.startsWith('UPDATE')) { updates.push({sql,args}); return {rows:[{id:'game'}]}; } return {rows:[]}; }, release() {}};
  const call = async extra => {
    const res = response();
    await heartbeat({database:{connect:async()=>db},params:{gameId:'game'},body:{period:2,remaining:300,running:false,clientRevision:7,...extra}}, res);
    return res;
  };
  const waiting = {phase:'waiting',team:'team',period:2,foulKey:'foul'};
  for (const state of [waiting, {...waiting,phase:'shooter',attempt:1,total:3},
    ...[1,2,3].map(attempt=>({...waiting,phase:'attempt',attempt,total:3,shooterName:'Player One'}))]) {
    assert.equal((await call({foulState:state})).body.accepted,true);
    const stored=JSON.parse(updates.at(-1).args[8]);
    assert.equal(updates.at(-1).args[7],true);
    assert.equal(stored.phase,state.phase);
    const game=publicLiveGame({status:'LIVE',live_clock:{period:2,foulState:stored}});
    assert.deepEqual(game.live_foul,stored);
    assert.equal(Object.hasOwn(game,'live_clock'),false);
    assert.equal(publicLiveGame({status:'FINISHED',live_clock:{period:2,foulState:stored}}).live_foul,undefined);
  }
  await call({foulStateRecorded:true});
  assert.deepEqual(updates.at(-1).args.slice(7),[true,'null'],'cancel and no-FT choices clear a Gson-omitted null');
  await call({});
  assert.deepEqual(updates.at(-1).args.slice(7),[false,'null'],'legacy recorder heartbeats preserve the existing state');
  for (const bad of [{...waiting,period:1},{...waiting,team:'home'}, {...waiting,phase:'attempt'},
    {...waiting,phase:'attempt',attempt:0,total:2}, {...waiting,phase:'attempt',attempt:3,total:2},
    {...waiting,phase:'attempt',attempt:1,total:4}]) {
    const before=updates.length;
    assert.equal((await call({foulState:bad})).code,400);
    assert.equal(updates.length,before);
  }
});
