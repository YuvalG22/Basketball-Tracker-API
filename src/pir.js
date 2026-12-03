// Counts each missed shot once, even if a block event was duplicated.
// Game and period boundaries prevent reused action IDs from joining unrelated shots.
export function shotsRejectedSql(playerPredicate = 'TRUE') {
  return `COUNT(*) FILTER (WHERE ${playerPredicate}
    AND e.type IN ('TWO_MISS','THREE_MISS')
    AND e.action_group_id IS NOT NULL AND btrim(e.action_group_id) <> ''
    AND EXISTS (SELECT 1 FROM events pir_block
      WHERE pir_block.game_remote_id = e.game_remote_id
        AND pir_block.period = e.period AND pir_block.action_group_id = e.action_group_id
        AND pir_block.type = 'OPP_BLK' AND NOT pir_block.is_deleted)
    AND (SELECT COUNT(*) FROM events pir_miss
      WHERE pir_miss.game_remote_id = e.game_remote_id
        AND pir_miss.period = e.period AND pir_miss.action_group_id = e.action_group_id
        AND pir_miss.type IN ('TWO_MISS','THREE_MISS') AND NOT pir_miss.is_deleted) = 1
  )::int AS shots_rejected`;
}

export function withPir(row, season = false) {
  const n = key => Number(row[key] ?? 0);
  const pir = season
    ? n('pts') + n('reb_total') + n('ast') + n('stl') + n('blk') + n('pf_drawn') -
      (n('fga') - n('fgm')) - (n('fta') - n('ftm')) - n('tov') - n('shots_rejected') - n('pf')
    : n('points') + n('rebounds') + n('assists') + n('steals') + n('blocks') + n('fouls_drawn') -
      n('two_miss') - n('three_miss') - n('ft_miss') - n('turnovers') - n('shots_rejected') - n('fouls');
  return { ...row, pir };
}
