import test from 'node:test';
import assert from 'node:assert/strict';
import { shotsRejectedSql, withPir } from '../src/pir.js';
import { getGameStats } from '../src/controllers/gamesController.js';
import { getPlayerStats } from '../src/controllers/playersController.js';
import { getSeasonStats } from '../src/controllers/statsController.js';

const gameStats = {points:'6',rebounds:'2',assists:'1',steals:'1',blocks:'1',fouls_drawn:'1',
  two_miss:'1',three_miss:'1',ft_miss:'1',turnovers:'1',shots_rejected:1,fouls:'2'};
test('PIR includes every positive and negative term, preserves negatives, and accepts SQL numeric strings', () => {
  assert.equal(withPir(gameStats).pir, 5);
  assert.equal(withPir({two_miss:1, shots_rejected:1}).pir, -2);
  assert.equal(withPir({}).pir, 0);
  assert.equal(withPir({pts:6,reb_total:2,ast:1,stl:1,blk:1,pf_drawn:1,fgm:2,fga:4,
    ftm:1,fta:2,tov:1,shots_rejected:1,pf:2}, true).pir, 5);
});

test('game, player, quarter and season responses expose PIR and shots rejected', async () => {
  const queries = [];
  const database = { async query(sql) {
    queries.push(sql);
    if (sql.includes('FROM players')) return {rows:[{id:'player'}]};
    if (sql.includes('FROM games g')) return {rows:[{id:'game'}]};
    if (sql.includes('g.id AS game_id')) return {rows:[{...gameStats,game_id:'game'}]};
    if (sql.includes('GROUP BY e.game_remote_id, e.period')) return {rows:[
      {...gameStats,game_remote_id:'game',period:1,three_miss:0},
      {game_remote_id:'game',period:2,three_miss:1},
    ]};
    if (sql.includes('p.id AS player_id')) return {rows:[gameStats]};
    return {rows:[]};
  }};
  let body;
  const response = {json(value) { body=value; }, status(value) { assert.equal(value,200); return this; }};
  await getGameStats({params:{gameId:'game'},database},response);
  assert.equal(body.players[0].pir,5);
  assert.equal(body.players[0].shots_rejected,1);
  await getPlayerStats({params:{playerId:'player'},query:{season:'26/27'},database},response);
  assert.equal(body.games[0].pir,5);
  assert.deepEqual(body.games[0].periods.map(row=>row.pir),[6,-1]);
  assert.equal(body.totals.pir,5);
  assert.equal(body.totals.shotsRejected,1);
  assert.equal(body.averages.pir,5);
  await getSeasonStats({query:{season:'26/27'},database:{query:async(sql)=>{
    queries.push(sql);
    return {rows:[{pts:2,fgm:1,fga:2,shots_rejected:1}]};
  }}},response,error=>{throw error;});
  assert.equal(body[0].pir,0);
  assert.equal(body[0].shots_rejected,1);
  assert.equal(queries.filter(sql=>sql.includes('AS shots_rejected')).length,4);
  assert.match(shotsRejectedSql(),/pir_block.game_remote_id = e.game_remote_id/);
  assert.match(shotsRejectedSql(),/pir_block.period = e.period/);
  assert.match(shotsRejectedSql(),/NOT pir_block.is_deleted/);
  assert.match(shotsRejectedSql(),/NOT pir_miss.is_deleted\) = 1/);
});
