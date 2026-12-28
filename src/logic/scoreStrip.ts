import type { LiveLanes, LiveStanding } from './liveStore';

/** A chip on the strip. */
export interface StripRow {
  username: string;
  score: number;
  rank: number;
}

/**
 * Whose pictures are under the name of a duet part's singer (PartSingers.tsx): everyone the score strip knows to sing
 * this song, and whoever has a microphone on at this page (`here`), if the part is theirs. You first, then by name, so
 * nobody moves with the scores.
 */
export function partSingers({ part, parts, scores, live, lanes = null, me, here }: {
  part: number;
  parts: Record<string, number | undefined>;
  scores: Record<string, unknown> | null | undefined;
  live: Record<string, number>;
  lanes?: LiveLanes | null;
  me: string;
  here: readonly string[];
}): string[] {
  const names = new Set([...here, ...(lanes ? [...lanes.pinned, ...lanes.spotlight] : [...Object.keys(scores ?? {}), ...Object.keys(live)])]);
  return [...names].filter(name => (parts[name] ?? 1) === part)
    .sort((a, b) => Number(b === me) - Number(a === me) || a.localeCompare(b));
}

/**
 * Who the score strip above the highway shows, best first (LiveScoreStrip.tsx).
 *
 * Everyone who has sung this song, with the newest score there is: the one
 * that rode along with their latest note (live.scores), else the scoreboard's.
 * More than `max` singers: the best ones, and your own place stays on the
 * strip as the last chip. In a crowd (party:lanes, past the lane count) the
 * server says who is on screen, and your standing among everyone comes from
 * it too (live.standing).
 *
 *   scores   { username: { score } } (the JSON scoreboard, React state)
 *   live     { username: score } (live.scores)
 *   lanes    { pinned, spotlight } or null; standing { rank, total, score } or null
 * Returns { rows: [{ username, score, rank }], mine: { rank, total, score } | null, key }
 * where `key` changes only when who is shown, or in which order, does.
 */
export function rankSingers({ scores, live, lanes = null, standing = null, me, max = 8 }: {
  scores: Record<string, { score?: number } | undefined> | null | undefined;
  live: Record<string, number>;
  lanes?: LiveLanes | null;
  standing?: LiveStanding | null;
  me: string;
  max?: number;
}): { rows: StripRow[]; mine: LiveStanding | null; key: string } {
  const board = scores ?? {};
  const names = lanes
    ? [...new Set([...lanes.pinned, ...lanes.spotlight])]
    : [...new Set([...Object.keys(board), ...Object.keys(live)])];
  const all: StripRow[] = names
    .map(username => ({ username, score: live[username] ?? board[username]?.score ?? 0, rank: 0 })) // (ranked next)
    .sort((a, b) => b.score - a.score || a.username.localeCompare(b.username));
  all.forEach((r, i) => { r.rank = i + 1; });

  let rows = all.slice(0, max);
  let mine: LiveStanding | null = null;
  if (lanes && standing) {
    // ranks among everyone, not just those on screen
    if (!rows.some(r => r.username === me)) mine = { rank: standing.rank, total: standing.total, score: standing.score };
    rows = rows.map(r => (r.username === me ? { ...r, rank: standing.rank } : r));
  } else if (all.length > max) {
    const own = all.find(r => r.username === me);
    if (own && !rows.includes(own)) rows = [...all.slice(0, max - 1), own];
  }
  // (your standing in a crowd changes seldom, with party:lanes: its score is in the key too)
  const key = rows.map(r => `${r.username}#${r.rank}`).join('\n') + (mine ? `\n=${mine.rank}/${mine.total}/${mine.score}` : '');
  return { rows, mine, key };
}
