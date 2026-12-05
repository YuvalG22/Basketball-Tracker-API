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
