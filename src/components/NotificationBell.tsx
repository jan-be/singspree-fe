import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { useNotifications } from '../logic/NotificationsContext';
import { acceptFriend, removeFriend, type Notifications, type ReplyNotice, type ReportAnswer } from '../logic/authApi';
import { achievementInfo, creditLine, type AchievementInfo } from '../logic/achievements';
import { timeAgo } from '../logic/timeAgo';
import Avatar from './Avatar';
import { BellIcon } from './Icons';

type FriendRequestItem = Notifications['friendRequests'][number];
type AchievementItem = Notifications['achievements'][number];
type Feed = Pick<Notifications, 'friendRequests' | 'achievements' | 'replies' | 'reports'>;

/** One line of the panel: a friend request, an achievement (a known one, with its info), an answer to a comment, or the answer to a report */
type FeedItem = { id: string; at: string; isNew: boolean } & (
  | { request: FriendRequestItem; achievement?: undefined; reply?: undefined; report?: undefined }
  | { achievement: AchievementItem; info: AchievementInfo; request?: undefined; reply?: undefined; report?: undefined }
  | { reply: ReplyNotice; request?: undefined; achievement?: undefined; report?: undefined }
  | { report: ReportAnswer; request?: undefined; achievement?: undefined; reply?: undefined });

const POLL_MS = 60_000;
const BADGE_MAX = 9;

const btn = {
  primary: 'btn btn-sm btn-primary',
  quiet: 'btn btn-sm btn-ghost',
};
// The footer's two ways onwards
const footLink = 'flex-1 px-3 py-3 text-sm font-medium text-center text-white/70 no-underline hover:text-white hover:bg-white/[0.06] transition-colors';

/** One list, newest first: friend requests, achievements, answers to comments and to reports, each with an id for the "new" marks. */
const feed = ({ friendRequests, achievements, replies, reports }: Partial<Feed>): FeedItem[] => [
  ...(friendRequests ?? []).map(r => ({ id: `r:${r.username}`, at: r.createdAt, isNew: r.isNew, request: r })),
  ...(achievements ?? []).flatMap(a => {
    const info = achievementInfo(a.key); // (an unknown key is left out)
    return info ? [{ id: `a:${a.key}`, at: a.unlockedAt, isNew: a.isNew, achievement: a, info }] : [];
  }),
  ...(replies ?? []).map(r => ({ id: `c:${r.id}`, at: r.createdAt, isNew: r.isNew, reply: r })),
  ...(reports ?? []).map(r => ({ id: `p:${r.id}`, at: r.at, isNew: r.isNew, report: r })),
].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

/** Where an answer is read: its song's page, with the comment it stands under first (WatchPage reads `c`) */
const replyLink = (r: ReplyNotice) => `/sing/${encodeURIComponent(r.songId)}?c=${r.threadId}`;

const songName = (a: { title: string | null; artist: string | null }) => (a.title ? `${a.artist ? `${a.artist} – ` : ''}${a.title}` : null);

/** The highlighted name or song in a line's sentence */
const strong = { name: <span className="font-semibold text-white" /> };

/** The round sign of an achievement or a report's answer, in its `tint` */
const Sign = ({ tint, children }: { tint: string; children: React.ReactNode }) => (
  <span aria-hidden="true" className={`flex-shrink-0 w-8 h-8 rounded-full bg-gradient-to-br ${tint} ring-1 ring-inset ring-white/15 flex items-center justify-center text-base`}>{children}</span>
);

/** A line that is one link: its picture or sign, the `title` sentence, and what else it says */
const LinkedLine = ({ to, onClick, icon, title, isFresh, children, ...data }: {
  to: string; onClick: () => void; icon: React.ReactNode; title: React.ReactNode; isFresh: boolean; children: React.ReactNode;
}) => (
  <li className={isFresh ? 'bg-hot/[0.06]' : ''} {...data}>
    <Link to={to} onClick={onClick} className="flex gap-3 px-4 py-3 no-underline hover:bg-white/[0.04] transition-colors">
      {icon}
      <span className="min-w-0 flex-1 block">
        <span className="block text-sm text-white/75 break-words">{title}</span>
        {children}
      </span>
    </Link>
  </li>
);

/**
 * The bell next to the avatar in the page header (signed in only). Its badge
 * counts the friend requests, achievements and answers to your comments that
 * arrived since the panel was last opened; the panel lists every pending
 * request with accept and decline, the achievements earned lately (each with
 * what it took), the answers of the last weeks (each opens its song at that
 * comment) and what became of the problems you reported with a song (each
 * opens the song). What you turned off in your settings (/settings#notifications)
 * is not sent at all. Opening it marks what it
 * shows as seen, so a request left pending stops lighting the badge but
 * stays in the list until it is answered.
 *
 * The panel is positioned against the nearest positioned ancestor, the
 * header's account cluster, so on a phone it lines up with the page edge.
 * `username`: the signed-in user's, whose profile it links to.
 */
const NotificationBell = ({ username }: { username: string }) => {
  const { t, i18n } = useTranslation();
  const { friendRequests, achievements = [], replies = [], reports = [], unseen, refresh, markSeen } = useNotifications();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // username being answered
  const [fresh, setFresh] = useState(() => new Set<string>()); // new when the panel opened: stays marked while it is open
  const ref = useRef<HTMLDivElement>(null);

  // Fresh while on screen: on mount, every minute, and when the tab comes back
  useEffect(() => {
    refresh();
    const tick = () => { if (document.visibilityState === 'visible') refresh(); };
    const id = setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !(e.target instanceof Node && ref.current.contains(e.target))) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const newIds = (data: Partial<Feed>) => new Set(feed(data).filter(item => item.isNew).map(item => item.id));

  const toggle = async () => {
    if (open) { setOpen(false); return; }
    setFresh(newIds({ friendRequests, achievements, replies, reports }));
    setOpen(true);
    // What is marked seen is what the panel shows: the latest, not the last poll
    const data = await refresh();
    if (data) {
      setFresh(newIds(data));
      markSeen(data);
    }
  };

  const answer = (fn: (username: string) => Promise<unknown>, username: string) => async () => {
    setBusy(username);
    try { await fn(username); } catch { /* transient; the list below says what is still pending */ }
    finally { setBusy(null); refresh(); }
  };

  const close = () => setOpen(false);
  const profile = (username: string) => `/u/${encodeURIComponent(username)}`;
  const items = feed({ friendRequests, achievements, replies, reports });

  return (
    <div ref={ref}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={unseen > 0 ? t('notifications.labelNew', { count: unseen }) : t('notifications.title')}
        title={t('notifications.title')}
        className={`btn-icon ${unseen > 0 ? 'text-white' : ''}`}
      >
        <BellIcon size={20} />
        {unseen > 0 && (
          <span
            aria-hidden="true"
            className="fill-hot absolute -top-0.5 -right-0.5 rtl:right-auto rtl:-left-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold leading-[18px] text-center tabular-nums ring-2 ring-[#1c1640]"
          >
            {unseen > BADGE_MAX ? `${BADGE_MAX}+` : unseen}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t('notifications.title')}
          className="pop absolute right-0 rtl:right-auto rtl:left-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] z-50 overflow-hidden"
        >
          <div className="px-4 pt-3.5 pb-3 border-b border-white/[0.07] text-sm font-semibold tracking-[-0.01em] text-white">{t('notifications.title')}</div>
          {items.length === 0 ? (
            <p className="px-4 py-8 text-sm text-white/45 text-center">{t('notifications.none')}</p>
          ) : (
            <ul className="max-h-[min(20rem,60vh)] overflow-y-auto divide-y divide-white/[0.07]">
              {items.map(item => {
                const { id, at } = item;
                const isFresh = fresh.has(id);
                const when = (
                  <p className="text-xs text-white/40 mt-0.5 flex items-center gap-1.5">
                    {isFresh && <span className="w-1.5 h-1.5 rounded-full bg-hot" aria-hidden="true" />}
                    {timeAgo(at, { lang: i18n.language })}
                  </p>
                );
                if (item.achievement) {
                  const { info } = item; // the feed holds known keys only, with their info
                  return (
                    <LinkedLine
                      key={id} to={`${profile(username)}#achievements`} onClick={close} isFresh={isFresh}
                      icon={<Sign tint="from-hot/30 to-neon-purple/25">{info.icon}</Sign>}
                      title={<Trans i18nKey="notifications.achievement" values={{ name: info.name }} components={strong} />}
                    >
                      {/* what it took: the name alone is a song line and says nothing of that */}
                      <span className="block text-[13px] text-white/60 break-words" data-achievement-desc="">{t(`achievements.desc.${info.key}`)}</span>
                      <span className="block text-[11px] text-hot/80 truncate">♪ {creditLine(info)}</span>
                      {when}
                    </LinkedLine>
                  );
                }
                if (item.reply) {
                  const a = item.reply;
                  const song = songName(a);
                  return (
                    <LinkedLine
                      key={id} data-reply-notice="" to={replyLink(a)} onClick={close} isFresh={isFresh}
                      icon={<Avatar username={a.username} src={a.avatar} size={32} className="flex-shrink-0" />}
                      title={<Trans i18nKey="notifications.reply" values={{ username: a.username }} components={strong} />}
                    >
                      {/* how it starts, or that it is spoken */}
                      <span className="block text-[13px] text-white/60 truncate">{a.text || (a.voice ? t('watch.voice') : '')}</span>
                      {song && <span className="block text-[11px] text-hot/80 truncate">♪ {song}</span>}
                      {when}
                    </LinkedLine>
                  );
                }
                if (item.report) {
                  const a = item.report;
                  const fixed = a.status === 'resolved';
                  return (
                    <LinkedLine
                      key={id} data-report-notice={a.status} to={`/sing/${encodeURIComponent(a.songId)}`} onClick={close} isFresh={isFresh}
                      icon={<Sign tint="from-emerald-400/25 to-neon-cyan/20">{fixed ? '🛠️' : '💬'}</Sign>}
                      title={<Trans i18nKey={fixed ? 'notifications.reportFixed' : 'notifications.reportAnswered'} values={{ song: songName(a) ?? a.songId }} components={strong} />}
                    >
                      {/* a line from us, as it was written */}
                      {a.reply && <span className="block text-[13px] text-white/60 break-words whitespace-pre-line">{a.reply}</span>}
                      {when}
                    </LinkedLine>
                  );
                }
                const r = item.request;
                return (
                  <li key={id} className={`flex gap-3 px-4 py-3 ${isFresh ? 'bg-hot/[0.06]' : ''}`}>
                    <Link to={profile(r.username)} onClick={close} className="flex-shrink-0" tabIndex={-1}>
                      <Avatar username={r.username} src={r.avatar} size={32} />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-white/75 break-words">
                        <Trans
                          i18nKey="notifications.friendRequest"
                          values={{ username: r.username }}
                          components={{ name: <Link to={profile(r.username)} onClick={close} className="font-semibold text-white no-underline hover:text-white hover:underline underline-offset-2" /> }}
                        />
                      </p>
                      {when}
                      <div className="flex gap-2 mt-2.5">
                        <button type="button" disabled={busy === r.username} onClick={answer(acceptFriend, r.username)} className={btn.primary}>{t('friends.accept')}</button>
                        <button type="button" disabled={busy === r.username} onClick={answer(removeFriend, r.username)} className={btn.quiet}>{t('friends.decline')}</button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex border-t border-white/[0.07] divide-x divide-white/[0.07]">
            <Link
              to={`${profile(username)}#friends`}
              onClick={close}
              className={footLink}
            >
              {t('notifications.allFriends')}
            </Link>
            <Link
              to={`${profile(username)}#achievements`}
              onClick={close}
              className={footLink}
            >
              {t('notifications.allAchievements')}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
