// The anchor is server receipt time, independent of the recorder's wall clock.
export function publicLiveGame(game) {
  const clock = game.status === 'LIVE' ? game.live_clock : null;
  const { live_clock, ...rest } = game;
  return { ...rest, ...(clock && Object.hasOwn(clock, 'foulState') ? {
    live_foul: clock.foulState?.period === clock.period ? clock.foulState : null,
  } : {}), ...(clock ? {
    current_period: clock.period, clock_sec_remaining: clock.remaining,
    is_clock_running: clock.running, clock_anchor_at: clock.at,
  } : {}), server_now: Date.now() };
}

const caches = new WeakMap();
export async function snapshot(req, res, pool, revision, read) {
  const database = req.database || pool;
  let cache = caches.get(database);
  if (!cache) { cache = new Map(); caches.set(database, cache); }
  const key = req.params.gameId, cached = cache.get(key);
  res.set?.('Cache-Control', 'no-store');
  if (cached && cached.revision === revision && Date.now() - cached.at < 1000)
    return res.json({...cached.body, game: publicLiveGame(cached.body.game)});
  let connection;
  try {
    connection = database.connect ? await database.connect() : database;
    await connection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    let status = 200, body;
    await read({...req, database: connection}, {
      status(value) { status = value; return this; }, json(value) { body = value; }
    });
    await connection.query('COMMIT');
    if (status === 200) {
      if (cache.size >= 64) cache.delete(cache.keys().next().value);
      cache.set(key, {body, revision, at: Date.now()});
      body = {...body, game: publicLiveGame(body.game)};
    }
    return res.status(status).json(body);
  } catch (error) {
    if (connection) await connection.query('ROLLBACK').catch(() => {});
    console.error('Live snapshot failed:', error.code || error.name);
    return res.status(500).json({message: 'Failed to fetch game stats'});
  } finally { if (connection !== database) connection?.release(); }
}
