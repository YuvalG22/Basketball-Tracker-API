import { HttpError } from './syncStore.js';

export function validateLiveFoulState(state, period) {
  if (state == null) return null;
  if (typeof state !== 'object' || Array.isArray(state) ||
      !['waiting', 'shooter', 'attempt'].includes(state.phase) ||
      !['team', 'opponent'].includes(state.team) || state.period !== period ||
      typeof state.foulKey !== 'string' || state.foulKey.length > 200 ||
      (state.shooterName != null && (typeof state.shooterName !== 'string' || state.shooterName.length > 300)))
    throw new HttpError(400, 'Invalid live foul state');
  const hasAttempts = state.attempt != null || state.total != null;
  if ((state.phase !== 'waiting' || hasAttempts) &&
      (!Number.isInteger(state.attempt) || !Number.isInteger(state.total) ||
       state.total < 1 || state.total > 3 || state.attempt < 1 || state.attempt > state.total))
    throw new HttpError(400, 'Invalid live free throw sequence');
  return { phase: state.phase, team: state.team, period, foulKey: state.foulKey,
    attempt: state.attempt ?? null, total: state.total ?? null, shooterName: state.shooterName ?? null };
}
