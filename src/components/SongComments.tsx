import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { apiUrl } from "../GlobalConsts";
import { useAuth } from "../logic/AuthContext";
import { blockKey, useBlocked } from "../logic/blocks";
import { timeAgo } from "../logic/timeAgo";
import {
  clock, compactNumber, deleteComment, fetchComment, fetchComments, fetchReplies, likesAfter, nextVote, postComment, reportComment, resamplePeaks, SocialError, voteComment,
  type SongComment, type Vote,
} from "../logic/songSocial";
import { recordVoiceNote, voiceNotesSupported, type VoiceNote, type VoiceNoteRecorder } from "../logic/voiceNote";
import Avatar from "./Avatar";
import VoicePlayer from "./VoicePlayer";
import { BlockedList, blockError } from "./BlockedPeople";
import { BlockIcon, FlagIcon, MicIcon, MoreIcon, ThumbIcon } from "./Icons";

const ERRORS = new Set(['failed', 'rate_limited', 'too_short', 'not_audio', 'too_large', 'mic', 'unauthorized', 'no_comment']);

type Limits = { chars: number; voiceSeconds: number };

/** A recording made here, not posted yet */
interface Draft {
  note: VoiceNote;
  url: string;
  peaks: number[];
}

/** The last levels the meter read, as bars that scroll by while recording */
const LiveLevels = ({ levels }: { levels: readonly number[] }) => (
  <div className="h-8 flex-1 min-w-0 flex items-center justify-end gap-[2px] overflow-hidden" aria-hidden="true">
    {levels.slice(-64).map((v, i) => (
      <span key={i} className="w-[3px] rounded-full flex-shrink-0 bg-hot" style={{ height: `${Math.max(10, v)}%` }} />
    ))}
  </div>
);

/**
 * Writing a comment: words, a voice recording, or both (the recording first,
 * a few words to go with it). Signed out, the way to sign in. With `parent`
 * it writes an answer to that comment (or to that answer: the server puts it
 * under the same comment, and tells whoever wrote it): smaller, the cursor in it at once
 * (after `initialText`, the name of whoever is answered), and Cancel
 * (`onCancel`) puts it away.
 */
const Composer = ({ songId, limits, onPosted, parent, initialText = '', onCancel }: {
  songId: string; limits: Limits; onPosted: (c: SongComment) => void; parent?: string; initialText?: string; onCancel?: () => void;
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const location = useLocation();
  const [text, setText] = useState(initialText);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const field = fieldRef.current;
    if (!parent || !field) return;
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
    field.scrollIntoView({ block: 'nearest' });
  }, [parent]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [recording, setRecording] = useState<{ seconds: number; levels: number[] } | null>(null);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [canRecord] = useState(voiceNotesSupported);
  const recorderRef = useRef<VoiceNoteRecorder | null>(null);
  const draftRef = useRef<Draft | null>(null);
  draftRef.current = draft;

  // Leaving the page ends a recording and frees a draft's audio
  useEffect(() => () => {
    recorderRef.current?.cancel();
    if (draftRef.current) URL.revokeObjectURL(draftRef.current.url);
  }, []);

  const keep = (note: VoiceNote) => {
    recorderRef.current = null;
    setRecording(null);
    setDraft({ note, url: URL.createObjectURL(note.blob), peaks: resamplePeaks(note.levels) });
  };

  const discard = () => {
    if (draft) URL.revokeObjectURL(draft.url);
    setDraft(null);
  };

  const record = async () => {
    setError(null);
    discard();
    setRecording({ seconds: 0, levels: [] });
    try {
      recorderRef.current = await recordVoiceNote({
        maxSeconds: limits.voiceSeconds,
        onLevel: (level, seconds) => setRecording(r => (r ? { seconds, levels: [...r.levels.slice(-80), level] } : r)),
        onLimit: keep,
      });
    } catch {
      setRecording(null);
      setError('mic');
    }
  };

  const stop = async () => {
    const recorder = recorderRef.current;
    if (recorder) keep(await recorder.stop());
  };

  const cancelRecording = () => {
    recorderRef.current?.cancel();
    recorderRef.current = null;
    setRecording(null);
  };

  const post = async () => {
    const words = text.trim();
    if (posting || (!words && !draft)) return;
    setPosting(true);
    setError(null);
    try {
      const { comment } = await postComment(songId, { text: words, audio: draft?.note.blob, parent });
      onPosted(comment);
      setText('');
      discard();
    } catch (e) {
      setError(e instanceof SocialError && ERRORS.has(e.code) ? e.code : 'failed');
    } finally {
      setPosting(false);
    }
  };

  if (!user) {
    return (
      <a
        href={`/login?next=${encodeURIComponent(location.pathname)}`}
        target="_blank"
        rel="noopener"
        className="flex items-center gap-3 rounded-2xl bg-white/[0.05] ring-1 ring-inset ring-white/[0.1] px-4 py-3 text-sm text-white/70 hover:text-white hover:bg-white/[0.08] transition-colors no-underline"
      >
        <MicIcon size={16} />
        {t('watch.signInToComment')}
      </a>
    );
  }

  const something = Boolean(text.trim() || draft);
  const placeholder = draft ? t('watch.addCaption') : parent ? t('watch.addReply') : t('watch.addComment');

  return (
    <div className="flex items-start gap-3" {...(parent ? { 'data-reply-composer': '' } : { 'data-comment-composer': '' })}>
      <Avatar username={user.username} src={user.avatar} size={parent ? 28 : 36} className="mt-0.5" />
      <div className="flex-1 min-w-0">
        {recording ? (
          <div className="flex items-center gap-3 h-11 rounded-2xl bg-white/[0.07] ring-1 ring-inset ring-[#ff5cd6]/50 pl-4 pr-1.5" role="status">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse flex-shrink-0" aria-hidden="true" />
            <span className="text-sm text-white/85 tabular-nums whitespace-nowrap">
              <span className="sr-only">{t('watch.recording')} </span>
              {clock(recording.seconds)} <span className="text-white/40">/ {clock(limits.voiceSeconds)}</span>
            </span>
            <LiveLevels levels={recording.levels} />
            <button type="button" onClick={cancelRecording} className="btn-icon w-8 h-8 text-white/60" aria-label={t('watch.discard')} title={t('watch.discard')}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
            <button type="button" onClick={stop} className="btn btn-sm btn-primary h-8 gap-1.5 px-3.5">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-white" aria-hidden="true" />
              {t('watch.stop')}
            </button>
          </div>
        ) : (
          <>
            {draft && (
              <div className="flex items-center gap-1.5 mb-2">
                <VoicePlayer src={draft.url} seconds={draft.note.seconds} peaks={draft.peaks} />
                <button type="button" onClick={discard} className="btn-icon w-8 h-8 text-white/55" aria-label={t('watch.discard')} title={t('watch.discard')}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
            )}
            <textarea
              ref={fieldRef}
              value={text}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); post(); } }}
              maxLength={limits.chars}
              rows={text.includes('\n') || text.length > 90 ? 3 : 1}
              placeholder={placeholder}
              aria-label={placeholder}
              className="field block min-h-11 resize-none rounded-2xl px-4 py-2.5 text-[15px] leading-snug"
            />
            <div className="mt-2 flex items-center gap-2">
              {canRecord && !draft && (
                <button type="button" onClick={record} className="btn btn-sm btn-ghost gap-1.5" data-voice-record="">
                  <MicIcon size={15} />
                  {t('watch.voice')}
                </button>
              )}
              <span className="flex-1" />
              {(something || onCancel) && (
                <button type="button" onClick={() => { setText(''); discard(); setError(null); onCancel?.(); }} className="btn btn-sm btn-ghost bg-transparent">
                  {t('playlists.cancel')}
                </button>
              )}
              <button type="button" onClick={post} disabled={!something || posting} className="btn btn-sm btn-primary disabled:opacity-40 disabled:cursor-not-allowed">
                {posting ? t('watch.posting') : t('watch.post')}
              </button>
            </div>
          </>
        )}
        {/* (an answer to a comment that went meanwhile says so in the words its report uses) */}
        {error && <p role="alert" className="mt-2 text-sm text-[#ff8a97]">{t(error === 'no_comment' ? 'watch.reportGone' : `watch.error.${error}`)}</p>}
      </div>
    </div>
  );
};

/** What came of reporting a comment */
type Reported = null | 'sending' | 'done' | 'failed' | 'limited' | 'gone';

const TRASH = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  </svg>
);
// Faint, there when the pointer is over the comment (always where there is no pointer to hover with)
const FAINT = 'text-white/30 hover:text-white hover:bg-white/10 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100';

// What stands under a comment: the two thumbs and Reply
const UNDER = 'h-7 rounded-full inline-flex items-center gap-1 text-xs text-white/55 hover:text-white hover:bg-white/10 aria-pressed:text-white transition-colors cursor-pointer';

/**
 * One comment or answer (`small`): who, when, the words, the recording.
 * Under it the two thumbs (how many are up is shown from the first on; how
 * many are down nobody is told) and Reply. At its end one faint button. On
 * your own it deletes the comment (it asks for a second click). On anyone
 * else's it opens a small menu: report the comment to the admins (a guest
 * may too), block its writer (logic/blocks.ts: all their comments go from
 * your pages), and for an admin delete it.
 */
const Comment = ({ comment, mine, admin, small = false, onDeleted, onBlock, onReply }: {
  comment: SongComment; mine: boolean; admin: boolean; small?: boolean; onDeleted: (id: string) => void;
  /** block the comment's writer; rejects when that did not work */
  onBlock: (person: SongComment['user']) => Promise<void>;
  /** open the box that answers it */
  onReply: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const location = useLocation();
  const [vote, setVote] = useState<Vote>(comment.vote);
  const [likes, setLikes] = useState(comment.likes);
  const [askSignIn, setAskSignIn] = useState(false);
  const voting = useRef(false);
  // (read again, a comment comes with the server's numbers)
  useEffect(() => { setVote(comment.vote); setLikes(comment.likes); }, [comment.vote, comment.likes]);
  useEffect(() => { if (user) setAskSignIn(false); }, [user]);
  const cast = async (pressed: 'up' | 'down') => {
    if (!user) { setAskSignIn(a => !a); return; }
    if (voting.current) return;
    voting.current = true;
    const before = vote;
    const after = nextVote(before, pressed);
    setVote(after);
    setLikes(n => likesAfter(n, before, after));
    try {
      const now = await voteComment(comment.id, after);
      setVote(now.vote);
      setLikes(now.likes);
    } catch {
      setVote(before);
      setLikes(n => likesAfter(n, after, before));
    } finally {
      voting.current = false;
    }
  };
  const [armed, setArmed] = useState(false);
  const [gone, setGone] = useState(false);
  const [reported, setReported] = useState<Reported>(null);
  const [menu, setMenu] = useState(false);
  const [blockFailed, setBlockFailed] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const name = comment.user.username;

  useEffect(() => {
    if (!armed) return undefined;
    const id = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(id);
  }, [armed]);

  // The menu closes on a press anywhere else and on Escape (a TV's Back presses its open toggle)
  useEffect(() => {
    if (!menu) return undefined;
    const outside = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
      setArmed(false);
    };
  }, [menu]);

  const remove = async () => {
    setGone(true);
    try {
      await deleteComment(comment.id, !mine);
      onDeleted(comment.id);
    } catch {
      setGone(false);
    }
  };

  const report = async () => {
    setMenu(false);
    setReported('sending');
    try {
      await reportComment(comment.id);
      setReported('done');
    } catch (e) {
      const code = e instanceof SocialError ? e.code : '';
      setReported(code === 'rate_limited' ? 'limited' : code === 'no_comment' ? 'gone' : 'failed');
    }
  };

  const block = async () => {
    setMenu(false);
    setBlockFailed(null);
    try { await onBlock(comment.user); } catch (e) { setBlockFailed(blockError(e)); }
  };

  // Deleting asks twice: the button (your own comment) or the menu's entry (an admin) says "Delete?" first
  const confirmDelete = () => {
    if (!armed) { setArmed(true); return; }
    setArmed(false);
    setMenu(false);
    remove();
  };

  // (sent, or nothing left to report: no need to offer it again)
  const reportSettled = reported === 'sending' || reported === 'done' || reported === 'gone';

  return (
    <div className={`group flex items-start gap-3 ${gone ? 'opacity-40' : ''}`} data-comment={comment.id} {...(small ? { 'data-reply': '' } : {})}>
      <a href={`/u/${encodeURIComponent(name)}`} target="_blank" rel="noopener" className="mt-0.5 flex-shrink-0" tabIndex={-1} aria-hidden="true">
        <Avatar username={name} src={comment.user.avatar} size={small ? 28 : 36} />
      </a>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-2 text-sm">
          <a href={`/u/${encodeURIComponent(name)}`} target="_blank" rel="noopener" className="font-semibold text-white hover:underline underline-offset-2 truncate">
            {name}
          </a>
          <time dateTime={comment.createdAt} className="text-xs text-white/45 whitespace-nowrap">{timeAgo(comment.createdAt, { lang: i18n.language })}</time>
        </div>
        {comment.text && <p className="mt-0.5 text-[15px] leading-snug text-white/90 whitespace-pre-wrap break-words">{comment.text}</p>}
        {comment.voice && (
          <VoicePlayer src={`${apiUrl}${comment.voice.url}`} seconds={comment.voice.seconds} peaks={comment.voice.peaks} className="mt-1.5" />
        )}
        {reported && reported !== 'sending' && (
          <p role={reported === 'done' ? 'status' : 'alert'} data-comment-reported={reported} className={`mt-1.5 text-xs ${reported === 'failed' || reported === 'limited' ? 'text-[#ff8a97]' : 'text-white/50'}`}>
            {t(reported === 'done' ? 'avatar.reported' : reported === 'gone' ? 'watch.reportGone' : reported === 'limited' ? 'avatar.reportLimited' : 'avatar.reportFailed')}
          </p>
        )}
        {blockFailed && <p role="alert" className="mt-1.5 text-xs text-[#ff8a97]">{t(blockFailed)}</p>}
        <div className="mt-1 -ml-1.5 flex flex-wrap items-center gap-x-0.5" data-comment-under="">
          <button type="button" onClick={() => cast('up')} aria-pressed={vote === 'up'} aria-label={t('watch.like')} title={t('watch.like')} data-comment-vote="up" className={`${UNDER} px-1.5`}>
            <ThumbIcon size={14} filled={vote === 'up'} />
            {likes > 0 && <span className="tabular-nums" data-comment-likes="">{compactNumber(likes, i18n.language)}</span>}
          </button>
          <button type="button" onClick={() => cast('down')} aria-pressed={vote === 'down'} aria-label={t('watch.dislike')} title={t('watch.dislike')} data-comment-vote="down" className={`${UNDER} px-1.5`}>
            <ThumbIcon size={14} down filled={vote === 'down'} />
          </button>
          <button type="button" onClick={onReply} data-comment-reply="" className={`${UNDER} px-2 font-semibold`}>{t('watch.reply')}</button>
        </div>
        {askSignIn && (
          <p className="mt-1 text-xs text-white/60" data-vote-sign-in="">
            {t('watch.signInToLike')}{' '}
            <a href={`/login?next=${encodeURIComponent(location.pathname)}`} target="_blank" rel="noopener" className="underline underline-offset-2 text-white/85 hover:text-white">{t('auth.signIn')}</a>
          </p>
        )}
      </div>
      {mine ? (
        <button
          type="button"
          onClick={confirmDelete}
          disabled={gone}
          data-comment-action="delete"
          className={`flex-shrink-0 h-7 rounded-full text-xs transition-colors cursor-pointer ${armed ? 'px-2.5 bg-red-500/20 text-red-200' : `w-7 grid place-items-center ${FAINT}`}`}
          aria-label={t('watch.delete')}
          title={t('watch.delete')}
        >
          {armed ? t('watch.deleteConfirm') : TRASH}
        </button>
      ) : (
        <div ref={menuRef} className="relative flex-shrink-0">
          <button
            type="button"
            onClick={() => setMenu(m => !m)}
            disabled={gone}
            aria-haspopup="menu"
            aria-expanded={menu}
            aria-label={t('block.more')}
            title={t('block.more')}
            data-comment-action="more"
            className={`w-7 h-7 rounded-full grid place-items-center transition-colors cursor-pointer ${menu ? 'text-white bg-white/[0.14]' : FAINT}`}
          >
            <MoreIcon size={16} />
          </button>
          {menu && (
            <div role="menu" className="pop absolute right-0 top-full mt-1 z-30 w-max min-w-44 max-w-[min(18rem,80vw)] p-1.5" data-comment-menu="">
              {!reportSettled && (
                <button type="button" role="menuitem" onClick={report} className="menu-item" data-comment-action="report">
                  <FlagIcon size={14} className="flex-shrink-0" />
                  {t('watch.report')}
                </button>
              )}
              <button type="button" role="menuitem" onClick={block} className="menu-item" data-comment-action="block">
                <BlockIcon size={14} className="flex-shrink-0" />
                <span className="min-w-0 truncate">{t('block.block', { name })}</span>
              </button>
              {admin && (
                <button type="button" role="menuitem" onClick={confirmDelete} className={`menu-item ${armed ? 'bg-red-500/20 text-red-200 hover:bg-red-500/25' : ''}`} data-comment-action="delete">
                  <span className="flex-shrink-0">{TRASH}</span>
                  {t(armed ? 'watch.deleteConfirm' : 'watch.delete')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * A comment with the answers to it. Reply (under the comment, or under one of
 * its answers: that one starts with "@name") opens a box right under the
 * comment; "3 replies" opens the answers, the oldest first, a page at a
 * time. What is written here is at the end of them at once. `focus`: this is
 * the comment a link named (a notification's): it comes into sight with its
 * answers open, and is lit for a moment.
 */
const Thread = ({ comment, songId, limits, admin, focus = false, blockedKeys, isBlocked, onDeleted, onBlock, onTotalChange }: {
  comment: SongComment; songId: string; limits: Limits; admin: boolean; focus?: boolean;
  /** the block list as one string: when it changes, answers that are open are read again */
  blockedKeys: string; isBlocked: (username: string) => boolean;
  /** the comment went, with this many of the song's comments (itself and its answers) */
  onDeleted: (id: string, gone: number) => void;
  onBlock: (person: SongComment['user']) => Promise<void>;
  onTotalChange: (delta: number) => void;
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  /** the server's pages so far, and what was written here since */
  const [loaded, setLoaded] = useState<SongComment[] | null>(null);
  const [added, setAdded] = useState<SongComment[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(comment.replies);
  /** the box to answer in: whose words it answers (the comment's, or one of its answers'), what it starts with, and `n` so that another Reply starts it anew */
  const [replying, setReplying] = useState<{ to: string; text: string; n: number } | null>(null);
  useEffect(() => { setCount(comment.replies); }, [comment.replies]);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const page = await fetchReplies(comment.id);
      setLoaded(page.comments);
      setMore(page.more);
      setAdded(a => a.filter(x => !page.comments.some(c => c.id === x.id)));
    } catch { /* the button stays */ } finally {
      setBusy(false);
    }
  }, [comment.id]);

  const loadMore = async () => {
    const last = loaded?.[loaded.length - 1];
    if (!last || busy) return;
    setBusy(true);
    try {
      const page = await fetchReplies(comment.id, last.id);
      setLoaded(l => [...(l ?? []), ...page.comments.filter(n => !(l ?? []).some(o => o.id === n.id))]);
      setMore(page.more);
    } catch { /* the button stays */ } finally {
      setBusy(false);
    }
  };

  // The block list changed: answers that were read are read again (an unblocked writer's were not sent)
  const readFor = useRef(blockedKeys);
  const wasRead = loaded !== null;
  useEffect(() => {
    if (readFor.current === blockedKeys) return;
    readFor.current = blockedKeys;
    if (wasRead) load();
  }, [blockedKeys, wasRead, load]);

  const toggle = () => {
    if (!open && loaded === null) load();
    setOpen(o => !o);
  };
  // The comment a link named: its answers open, and it comes to the top of what is to see
  const rowRef = useRef<HTMLLIElement>(null);
  const [lit, setLit] = useState(focus);
  useEffect(() => {
    if (!focus) return undefined;
    if (comment.replies > 0) { load(); setOpen(true); }
    rowRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    const id = setTimeout(() => setLit(false), 2600);
    return () => clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when it comes onto the page
  const reply = (to: string, text: string) => setReplying(r => ({ to, text, n: (r?.n ?? 0) + 1 }));
  const posted = (c: SongComment) => {
    setAdded(a => [...a, c]);
    setReplying(null);
    onTotalChange(1);
    if (loaded === null && count > 0) load();
    setCount(n => n + 1);
    setOpen(true);
  };
  const removed = (id: string) => {
    setLoaded(l => l?.filter(x => x.id !== id) ?? null);
    setAdded(a => a.filter(x => x.id !== id));
    setCount(n => Math.max(0, n - 1));
    onTotalChange(-1);
  };

  const all = [...(loaded ?? []), ...added.filter(a => !(loaded ?? []).some(l => l.id === a.id))];
  const shown = all.filter(r => !isBlocked(r.user.username));
  // (the count is the server's; what is hidden here of what it sent comes off it)
  const counted = Math.max(shown.length, count - (all.length - shown.length));

  return (
    <li
      ref={rowRef}
      data-thread={comment.id}
      {...(focus ? { 'data-thread-focus': '' } : {})}
      className={`transition-colors duration-700 ${focus ? '-mx-3 px-3 py-2.5 rounded-2xl' : ''} ${lit ? 'bg-white/[0.07]' : ''}`}
    >
      <Comment comment={comment} mine={comment.mine} admin={admin} onDeleted={id => onDeleted(id, 1 + count)} onBlock={onBlock} onReply={() => reply(comment.id, '')} />
      {(replying || counted > 0) && (
        // (under the comment's words: its picture's width and the gap to them)
        <div className="mt-2 pl-12 space-y-3">
          {replying && (
            <Composer key={replying.n} songId={songId} limits={limits} parent={replying.to} initialText={replying.text} onPosted={posted} onCancel={() => setReplying(null)} />
          )}
          {counted > 0 && (
            <button
              type="button"
              onClick={toggle}
              aria-expanded={open}
              data-replies-toggle=""
              className="-ml-2.5 h-8 px-2.5 rounded-full inline-flex items-center gap-1.5 text-[13px] font-semibold text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg>
              {t('watch.replies', { count: counted })}
            </button>
          )}
          {open && shown.length > 0 && (
            <ul className="space-y-4" data-replies="">
              {shown.map(r => (
                <li key={r.id}>
                  <Comment small comment={r} mine={r.mine} admin={admin} onDeleted={removed} onBlock={onBlock} onReply={() => reply(r.id, `@${r.user.username} `)} />
                </li>
              ))}
            </ul>
          )}
          {open && more && (
            <button type="button" onClick={loadMore} disabled={busy} className="btn btn-sm btn-ghost">
              {busy ? t('sections.loading') : t('watch.moreReplies')}
            </button>
          )}
        </div>
      )}
    </li>
  );
};

export interface SongCommentsProps {
  songId: string;
  /** how many comments the song has, answers included (its social numbers), and what to do when some are posted or deleted here */
  total: number;
  onTotalChange: (delta: number) => void;
  limits: Limits;
  /** the list of blocked people changed: the song's numbers are counted without (or with) their comments */
  onBlocksChange?: () => void;
  /** a comment the page was opened for (a notification's link): shown first, its answers open */
  focus?: string | null;
}

/**
 * A song's comments under its player (the watch page): the box to write or
 * record one, then the comments, the newest first, a page at a time, each
 * with the answers to it (Thread). Not
 * those of people you blocked (logic/blocks.ts): the server leaves them out
 * for an account, and here they are left out for anyone, at once. When the
 * list changes the comments are read again, quietly: an unblocked writer's
 * were not sent before. Under the comments, while anyone is blocked, a faint
 * line says so and opens the list with the way back.
 *
 * `focus` names a comment the page was opened for: it is read by itself (it
 * may be far down the list) and stands first.
 */
const SongComments = ({ songId, total, onTotalChange, limits, onBlocksChange, focus = null }: SongCommentsProps) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { list: blocked, isBlocked, block, unblock } = useBlocked();
  const [comments, setComments] = useState<SongComment[] | null>(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  /** whom the last block here was of: said above the comments, with the way back */
  const [justBlocked, setJustBlocked] = useState<SongComment['user'] | null>(null);
  const [showBlocked, setShowBlocked] = useState(false);
  const [undoFailed, setUndoFailed] = useState(false);
  /** the comment a link named, once read */
  const [pinned, setPinned] = useState<SongComment | null>(null);

  // (signing in or out changes which comments are "mine": read again)
  const viewer = user?.id ?? null;
  useEffect(() => {
    let gone = false;
    setComments(null);
    fetchComments(songId)
      .then(page => { if (!gone) { setComments(page.comments); setMore(page.more); } })
      .catch(() => { if (!gone) setComments([]); });
    return () => { gone = true; };
  }, [songId, viewer]);

  useEffect(() => {
    setPinned(null);
    if (!focus) return undefined;
    let gone = false;
    fetchComment(songId, focus).then(c => { if (!gone) setPinned(c); }).catch(() => { /* gone meanwhile: the list as ever */ });
    return () => { gone = true; };
  }, [songId, viewer, focus]);

  // The block list changed (here, in the list under the comments, or an account's arrived): the first page again,
  // without the placeholder rows, and the song's numbers with it
  const blockedKeys = blocked.map(p => blockKey(p.username)).sort().join('/');
  const readFor = useRef(blockedKeys);
  const blocksChanged = useRef(onBlocksChange);
  blocksChanged.current = onBlocksChange;
  useEffect(() => {
    if (readFor.current === blockedKeys) return undefined;
    readFor.current = blockedKeys;
    let gone = false;
    blocksChanged.current?.();
    fetchComments(songId)
      .then(page => { if (!gone) { setComments(page.comments); setMore(page.more); } })
      .catch(() => { /* what is here stays */ });
    return () => { gone = true; };
  }, [blockedKeys, songId]);

  const loadMore = useCallback(async () => {
    const last = comments?.[comments.length - 1];
    if (!last || loading) return;
    setLoading(true);
    try {
      const page = await fetchComments(songId, last.id);
      setComments(c => [...(c ?? []), ...page.comments.filter(n => !(c ?? []).some(o => o.id === n.id))]);
      setMore(page.more);
    } catch { /* the button stays */ } finally {
      setLoading(false);
    }
  }, [comments, loading, songId]);

  const blockWriter = async (person: SongComment['user']) => {
    await block(person);
    setUndoFailed(false);
    setJustBlocked(person);
  };
  const undoBlock = async () => {
    if (!justBlocked) return;
    setUndoFailed(false);
    try {
      await unblock(justBlocked.username);
      setJustBlocked(null);
    } catch {
      setUndoFailed(true);
    }
  };
  // (unblocked from the list under the comments: nothing left to undo)
  const undoable = justBlocked && isBlocked(justBlocked.username) ? justBlocked : null;
  const blockedCount = blocked.length;
  useEffect(() => { if (blockedCount === 0) setShowBlocked(false); }, [blockedCount]);
  // (the comment a link named stands first, and not a second time where the list has it)
  const listed = comments && pinned ? [pinned, ...comments.filter(c => c.id !== pinned.id)] : comments;
  const shown = listed?.filter(c => !isBlocked(c.user.username)) ?? null;
  // The song's number is the server's: for an account without the blocked already, for anyone else with them. What
  // is hidden here of what was sent comes off it
  const counted = Math.max(0, total - ((listed?.length ?? 0) - (shown?.length ?? 0)));

  return (
    <section aria-label={t('watch.comments', { count: counted })} data-song-comments="">
      <h2 className="text-lg font-semibold tracking-[-0.01em] text-white mb-4">{t('watch.comments', { count: counted })}</h2>
      <Composer
        songId={songId}
        limits={limits}
        onPosted={(c) => { setComments(list => [c, ...(list ?? [])]); onTotalChange(1); }}
      />
      {comments === null ? (
        <div className="mt-6 space-y-5" aria-hidden="true">
          {[0, 1].map(i => (
            <div key={i} className="flex gap-3">
              <div className="w-9 h-9 rounded-full bg-white/[0.06] animate-pulse" />
              <div className="flex-1 space-y-2 pt-1">
                <div className="h-3 w-32 rounded-full bg-white/[0.06] animate-pulse" />
                <div className="h-3 w-2/3 rounded-full bg-white/[0.04] animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <>
          {undoable && (
            <p role="status" data-just-blocked="" className="mt-6 -mb-1 text-sm text-white/60">
              {t('block.done', { name: undoable.username })}{' '}
              <button type="button" onClick={undoBlock} className="underline underline-offset-2 text-white/85 hover:text-white cursor-pointer">{t('block.undo')}</button>
              {undoFailed && <span role="alert" className="ml-2 text-[#ff8a97]">{t('block.failed')}</span>}
            </p>
          )}
          {shown && shown.length === 0 ? (
            <p className="mt-6 text-sm text-white/45">{t('watch.noComments')}</p>
          ) : (
            <ul className="mt-6 space-y-5">
              {(shown ?? []).map(c => (
                <Thread
                  key={c.id === pinned?.id ? `${c.id}:focus` : c.id}
                  focus={c.id === pinned?.id}
                  comment={c}
                  songId={songId}
                  limits={limits}
                  admin={Boolean(user?.isAdmin)}
                  blockedKeys={blockedKeys}
                  isBlocked={isBlocked}
                  onDeleted={(id, gone) => { setComments(list => (list ?? []).filter(x => x.id !== id)); setPinned(p => (p?.id === id ? null : p)); onTotalChange(-gone); }}
                  onBlock={blockWriter}
                  onTotalChange={onTotalChange}
                />
              ))}
            </ul>
          )}
        </>
      )}
      {more && (
        <button type="button" onClick={loadMore} disabled={loading} className="btn btn-sm btn-ghost mt-5">
          {loading ? t('sections.loading') : t('watch.showMore')}
        </button>
      )}
      {blockedCount > 0 && (
        <div className="mt-6 text-xs text-white/40" data-blocked-note="">
          <button type="button" onClick={() => setShowBlocked(s => !s)} aria-expanded={showBlocked} className="hover:text-white/80 underline underline-offset-2 decoration-white/20 cursor-pointer text-left">
            {t('block.hidden', { count: blockedCount })}
          </button>
          {showBlocked && <BlockedList className="mt-2 max-w-sm" />}
        </div>
      )}
    </section>
  );
};

export default SongComments;
