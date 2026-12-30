import { apiUrl } from '../GlobalConsts';
import { confirmed } from './confirmAdmin';
import { getGuestId } from './sessionId';

/**
 * What people leave on a song's watch page (backend routes/songSocial.ts):
 * its plays and votes, and its comments, in words or as a voice recording,
 * with the answers to them.
 */

/** A thumb up, a thumb down, or neither. Of other people's votes only the number of ups is ever sent (`likes`). */
export type Vote = 'up' | 'down' | null;

/** How many voted a song or a comment up, and your own vote */
export interface Votes {
  likes: number;
  vote: Vote;
}

export interface SongSocial extends Votes {
  plays: number;
  /** comments and the answers to them */
  comments: number;
  limits: { chars: number; voiceSeconds: number };
}

export interface CommentVoice {
  /** the recording's path under the API ('/comments/…/voice') */
  url: string;
  seconds: number;
  /** the waveform: loudness per slice, 0..100 */
  peaks: number[];
}

export interface SongComment extends Votes {
  id: string;
  text: string;
  voice: CommentVoice | null;
  createdAt: string;
  user: { username: string; avatar: string | null };
  mine: boolean;
  /** an answer: the comment it answers; null: a comment on the song */
  parentId: string | null;
  /** how many answers it has (an answer has none) */
  replies: number;
}

/** A refusal's code ('unauthorized', 'rate_limited', 'too_short', 'not_audio', 'too_large', 'empty', 'no_comment', 'self', 'bad_request', 'failed') */
export class SocialError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${apiUrl}${path}`, init);
  } catch {
    throw new SocialError('failed');
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) throw new SocialError(typeof body?.code === 'string' ? body.code : 'failed');
  return body.data as T;
}

const song = (songId: string) => `/songs/${encodeURIComponent(songId)}`;

export const fetchSocial = (songId: string) => call<SongSocial>(`${song(songId)}/social`);

const json = (method: string, body: object): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Vote a song up or down, or take the vote back (null). Resolves to its likes and your vote as kept. */
export const setVote = (songId: string, vote: Vote) => call<Votes>(`${song(songId)}/vote`, json('PUT', { vote }));

/** The same for a comment or an answer */
export const voteComment = (id: string, vote: Vote) => call<Votes>(`/comments/${id}/vote`, json('PUT', { vote }));

/** What a press on a thumb makes of a vote: the same thumb again takes it back */
export const nextVote = (now: Vote, pressed: 'up' | 'down'): Vote => (now === pressed ? null : pressed);

/** The likes shown once your vote went from `before` to `after` (at once; the server's count follows) */
export const likesAfter = (likes: number, before: Vote, after: Vote) => Math.max(0, likes + (after === 'up' ? 1 : 0) - (before === 'up' ? 1 : 0));

/** A page of a song's comments (not the answers to them), the newest first; `before`: the last comment of the page before */
export const fetchComments = (songId: string, before?: string) =>
  call<{ comments: SongComment[]; more: boolean }>(`${song(songId)}/comments${before ? `?before=${before}` : ''}`);

/**
 * One comment of the song as the list has it; an answer's id gives the comment it stands under (what a notification
 * leads to). Rejects with 'no_comment' when it is gone.
 */
export const fetchComment = (songId: string, id: string) => call<{ comment: SongComment }>(`${song(songId)}/comments/${id}`).then(d => d.comment);

/** A comment's id as a link carries it (`?c=`), or null for anything else */
export const commentIdOf = (value: string | null | undefined) => (value && /^[1-9]\d{0,15}$/.test(value) ? value : null);

/** A page of the answers to a comment, the oldest first; `after`: the last answer of the page before */
export const fetchReplies = (commentId: string, after?: string) =>
  call<{ comments: SongComment[]; more: boolean }>(`/comments/${commentId}/replies${after ? `?after=${after}` : ''}`);

/** Post a comment: words, a voice recording, or both. `parent`: the comment it answers */
export function postComment(songId: string, { text, audio, parent }: { text: string; audio?: Blob | null; parent?: string | null }) {
  if (!audio) {
    return call<{ comment: SongComment }>(`${song(songId)}/comments`, json('POST', { text, ...(parent ? { parent } : {}) }));
  }
  const form = new FormData();
  if (text) form.append('text', text);
  if (parent) form.append('parent', parent);
  form.append('audio', audio, 'voice');
  return call<{ comment: SongComment }>(`${song(songId)}/comments`, { method: 'POST', body: form });
}

/** Delete a comment (its answers go with it): your own, or (`asAdmin`) anyone's through the admin console's route, which notes who removed it */
export const deleteComment = (id: string, asAdmin = false) =>
  confirmed(() => call<void>(asAdmin ? `/admin/comments/${id}` : `/comments/${id}`, { method: 'DELETE' }));

/**
 * Tell the admins that a comment should not be there (backend commentReports.ts). Anyone may, guests too (known by
 * this browser's id). Resolves to { already } (true: your report on it is still open).
 */
export const reportComment = (id: string) => call<{ already: boolean }>(`/comments/${id}/reports`, json('POST', { guestId: getGuestId() }));

/** How often each of these songs was played, by song id (songs never played are left out) */
export const fetchPlays = (songIds: string[]) =>
  (songIds.length ? call<Record<string, number>>(`/song-plays?ids=${songIds.map(encodeURIComponent).join(',')}`) : Promise.resolve({}));

/** 1234 → "1.2K" in the user's language */
export function compactNumber(n: number, lang = 'en') {
  try {
    return new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  } catch {
    return String(n);
  }
}

/** 75.4 → "1:15" */
export const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * `bars` loudness values 0..100 out of any number of them: each bar the
 * loudest of its share (what the recorder metered while it ran → the
 * waveform shown before the server has measured the real one).
 */
export function resamplePeaks(levels: readonly number[], bars = 48) {
  if (levels.length === 0) return [];
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    const from = Math.floor((i * levels.length) / bars);
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / bars));
    let top = 0;
    for (let k = from; k < to && k < levels.length; k++) top = Math.max(top, levels[k]);
    out.push(top);
  }
  const loudest = Math.max(1, ...out);
  return out.map(v => Math.max(4, Math.round((v / loudest) * 100)));
}
