// Counts are aggregated across every non-deleted event, including unassigned events.
export function buildTeamStats(game, rows) {
  const counts = Object.fromEntries(rows.map(row => [row.type, Number(row.count)]));
  const n = type => counts[type] ?? 0;
  const opponentScoring = ["TWO", "THREE", "FT"].some(type => n(`OPP_${type}_MADE`) > 0);
  const opponentRebounds = n("OPP_REB_O") + n("OPP_REB_D");
  const shooting = (type, opponent) => {
    const prefix = opponent ? "OPP_" : "";
    const made = opponent && !opponentScoring ? null : n(`${prefix}${type}_MADE`);
    const miss = n(`${prefix}${type}_MISS`);
    const attempts = made != null && (!opponent || miss > 0) ? made + miss : null;
    return { made, attempts, percentage: attempts > 0 && made != null ? made / attempts * 100 : null };
  };
  const team = opponent => {
    const two = shooting("TWO", opponent), three = shooting("THREE", opponent), ft = shooting("FT", opponent);
    const made = two.made == null || three.made == null ? null : two.made + three.made;
    const attempts = two.attempts == null || three.attempts == null ? null : two.attempts + three.attempts;
    return {
      points: Number((opponent ? game.opponent_score : game.team_score) ?? 0),
      fg: { made, attempts, percentage: attempts > 0 && made != null ? made / attempts * 100 : null }, two, three, ft,
      rebounds: opponent ? opponentRebounds || null : n("REB_OFF") + n("REB_DEF"),
      offensive_rebounds: opponent ? (opponentRebounds ? n("OPP_REB_O") : null) : n("REB_OFF"),
      defensive_rebounds: opponent ? (opponentRebounds ? n("OPP_REB_D") : null) : n("REB_DEF"),
      assists: opponent ? n("OPP_AST") || null : n("AST"), steals: opponent ? n("OPP_STL") || null : n("STL"), blocks: opponent ? n("OPP_BLK") || null : n("BLK"),
      turnovers: opponent ? n("OPP_TOV") || null : n("TOV"), fouls: opponent ? (n("OPP_PF") + n("OPP_TECH_PLAYER")) || null : n("PF") + n("TECH_PLAYER"),
      fouls_drawn: opponent ? null : n("PF_DRAWN"),
    };
  };
  return { afeka: team(false), opponent: team(true) };
}
