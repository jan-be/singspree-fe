import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Avatar from './Avatar';
import VoicePlayer from './VoicePlayer';
import AdminAppSignups from './AdminAppSignups';
import AdminFeedback from './AdminFeedback';
import { btn, Badge, StatusSection, Thumb, useAgo, useName, useStatusList, type AdminActions } from './AdminParts';
import { formatTime } from '../logic/songRegions';
import { deviceLabel } from '../logic/deviceLabel';
import { apiUrl } from '../GlobalConsts';
import {
  getAdminReports, adminReviewReport, getAdminAvatarReports, adminReviewAvatarReport, adminRemoveAvatar,
  getAdminCommentReports, adminReviewCommentReport, adminRemoveComment, getAdminUserReports, adminReviewUserReport,
} from '../logic/authApi';
import type { AdminAvatarReport, AdminCommentReport, AdminSongReport, AdminUserReport, AvatarReportStatus, CommentReportStatus, SongReportStatus, UserReportStatus } from '../logic/authApi';

/**
 * /admin's inbox: what people sent the admins. Song reports, reported
 * profile pictures, comments and people, each settled with a button here, the addresses left for
 * the Android and iOS apps (AdminAppSignups.tsx) and the answers to "How do you
 * like SingSpree?" (AdminFeedback.tsx).
 */

/** Closing a report AND telling its reporter (their bell, their inbox where they want that), with a line for them or none */
type ReportTell = { reply: string };

/**
 * One song report (backend songReports.ts): the song (opens it, where Fix
 * timing is), what is wrong, the reporter's note and what their device knew
 * then, and the buttons to settle it.
 */
const ReportRow = ({ report: r, busy, onReview }: { report: AdminSongReport; busy: boolean; onReview: (r: AdminSongReport, status: SongReportStatus, tell?: ReportTell) => void }) => {
  const { t } = useTranslation();
  // A line for the reporter: it goes out with "Fixed and notify", or with Dismiss (which tells them only with a line)
  const [reply, setReply] = useState('');
  // How the reporter hears back: an account's setting; a guest's report has nobody to tell
  const hears = !r.username ? 'guest' : r.reporterNotify === 'none' || r.reporterNotify === 'site' ? r.reporterNotify : 'email';
  // "Fixed" closes the report and tells nobody; "Fixed and notify" is for what we are sure is fixed
  const canTell = hears === 'email' || hears === 'site';
  const line = reply.trim();
  const ago = useAgo();
  const name = useName();
  const c: Partial<NonNullable<AdminSongReport['context']>> = r.context ?? {};
  const facts = [
    c.videoTime != null ? t('admin.reports.at', { time: formatTime(c.videoTime) }) : null,
    c.gap != null ? t('admin.reports.gap', { ms: Math.round(c.gap) }) : null,
    c.delayMs != null ? t(c.delaySource === 'bleed' ? 'admin.reports.delayMeasured' : c.delaySource === 'voice' ? 'admin.reports.delayVoice' : 'admin.reports.delayFixed', { ms: c.delayMs }) : null,
    // the reporter's microphone at that moment: off, failed to start, or how far its windows got
    c.mic ? (c.mic.error ? t('admin.reports.micFailed', { kind: c.mic.error })
      : !c.mic.on ? t('admin.reports.micOff')
        : t('admin.reports.micOn', { windows: c.mic.windows ?? 0, gated: c.mic.gated ?? 0, pitched: c.mic.pitched ?? 0, gain: c.mic.gain ?? 1, verdict: t(c.mic.singing === false ? 'admin.reports.micTalk' : 'admin.reports.micSinging') })) : null,
    c.isHost != null ? (c.isHost ? t('admin.reports.host') : t('admin.reports.joiner')) : null,
    r.userAgent ? deviceLabel(r.userAgent, r.os) : null,
  ].filter(Boolean);
  return (
    <li className="px-4 py-3 space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <Link to={`/sing/${r.songId}`} className="flex items-center gap-3 min-w-0 rounded-xl -m-1.5 p-1.5 no-underline hover:bg-white/[0.05] transition-colors">
          <Thumb videoId={r.videoId} />
          <div className="min-w-0">
            <div className="text-sm font-medium text-white truncate">{r.title ?? r.songId}</div>
            <div className="text-xs text-white/55 truncate">
              {r.artist}{r.openForSong > 1 && r.status === 'open' ? <span className="text-amber-300"> · {t('admin.reports.openForSong', { count: r.openForSong })}</span> : null}
            </div>
          </div>
        </Link>
        <div className="flex items-center gap-2 flex-shrink-0">
          {r.status === 'open'
            ? (
              <>
                <button type="button" disabled={busy} onClick={() => onReview(r, 'resolved')} className={btn.primary}>{t('admin.reports.resolve')}</button>
                {canTell && <button type="button" disabled={busy} onClick={() => onReview(r, 'resolved', { reply: line })} className={btn.primary} data-report-notify="">{t('admin.reports.resolveNotify')}</button>}
                <button type="button" disabled={busy} onClick={() => onReview(r, 'dismissed', canTell && line ? { reply: line } : undefined)} className={btn.quiet}>{t('admin.reports.dismiss')}</button>
              </>
            )
            : <button type="button" disabled={busy} onClick={() => onReview(r, 'open')} className={btn.quiet}>{t('admin.reports.reopen')}</button>}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {r.kinds.map(k => <Badge key={k} tone={k === 'timing' ? 'magenta' : k === 'unavailable' ? 'red' : 'yellow'}>{t(`report.kinds.${k}`)}</Badge>)}
      </div>
      {r.comment && <p className="text-sm text-white/85 whitespace-pre-line break-words">{r.comment}</p>}
      <div className="text-xs text-white/45">
        {r.username
          ? <Link to={`/u/${encodeURIComponent(r.username)}`} className="font-medium text-neon-cyan hover:text-neon-cyan hover:underline underline-offset-4">{r.username}</Link>
          : <span>{r.nickname ? name(r.nickname) : t('admin.plays.guest')}</span>}
        {r.partyId ? ` · ${t('admin.plays.inParty', { partyId: r.partyId })}` : ''} · {ago(r.updatedAt ?? r.createdAt)}
        {facts.length ? ` · ${facts.join(' · ')}` : ''}
      </div>
      {r.status === 'open' && hears !== 'guest' && (
        <label className="block" data-report-reply="">
          <span className="block text-xs text-white/45 mb-1">{t(`admin.reports.hears.${hears}`)}</span>
          <input type="text" value={reply} onChange={e => setReply(e.target.value)} maxLength={500} disabled={busy || hears === 'none'}
            placeholder={t('admin.reports.replyPlaceholder')} className="field h-9 px-3 text-sm w-full" />
        </label>
      )}
      {r.status === 'open' && hears === 'guest' && <div className="text-xs text-white/35">{t('admin.reports.hears.guest')}</div>}
      {r.status !== 'open' && (
        <div className="text-xs text-white/45">
          {t(`admin.reports.was.${r.status}`, { name: r.reviewedBy ?? '?', time: r.reviewedAt ? ago(r.reviewedAt) : '' })}
          {r.adminNote ? ` — ${r.adminNote}` : ''}
          {r.notify ? <span className="block mt-0.5 text-white/60" data-report-told="">{r.reply ? t('admin.reports.told', { reply: r.reply }) : t('admin.reports.toldPlain')}</span> : null}
        </div>
      )}
    </li>
  );
};

/**
 * One reported profile picture (backend avatarReports.ts): the picture as it
 * is now, large enough to judge, whose it is, who reported it where, and
 * Remove picture (the admin removal: it settles every open report on that
 * account) or Dismiss.
 */
const AvatarReportRow = ({ report: r, busy, onRemove, onReview }: {
  report: AdminAvatarReport; busy: boolean; onRemove: (r: AdminAvatarReport) => void; onReview: (r: AdminAvatarReport, status: 'dismissed' | 'open') => void;
}) => {
  const { t } = useTranslation();
  const ago = useAgo();
  const where = r.place === 'party'
    ? t('admin.avatarReports.inParty', { partyId: r.partyId ?? '?' })
    : r.place === 'profile' ? t('admin.avatarReports.onProfile') : null;
  const by = r.reporter ?? (r.nickname ? `${r.nickname} (${t('admin.plays.guest')})` : t('admin.plays.guest'));
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-3 sm:px-4 py-3" data-testid="avatar-report">
      <div className="flex items-center gap-3 min-w-0">
        <Avatar username={r.username} src={r.avatar} size={64} />
        <div className="min-w-0">
          <Link to={`/u/${encodeURIComponent(r.username)}`} className="text-white hover:text-white hover:underline decoration-white/30 underline-offset-4 font-semibold truncate">{r.username}</Link>
          {r.openForUser > 1 && r.status === 'open' && <span className="text-xs text-amber-300"> · {t('admin.avatarReports.openForUser', { count: r.openForUser })}</span>}
          <div className="text-xs text-white/55">
            {t('admin.avatarReports.by', { name: by })}{where ? ` · ${where}` : ''} · {ago(r.createdAt)}
          </div>
          {!r.stillCurrent && <div className="text-xs text-white/45">{r.avatar ? t('admin.avatarReports.replaced') : t('admin.avatarReports.gone')}</div>}
          {r.status !== 'open' && <div className="text-xs text-white/45">{t(`admin.avatarReports.was.${r.status}`, { name: r.reviewedBy ?? '?', time: r.reviewedAt ? ago(r.reviewedAt) : '' })}</div>}
        </div>
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        {r.status === 'open' ? (
          <>
            {r.avatar && <button type="button" disabled={busy} onClick={() => onRemove(r)} className={btn.danger}>{t('admin.users.removeAvatar')}</button>}
            <button type="button" disabled={busy} onClick={() => onReview(r, 'dismissed')} className={btn.quiet}>{t('admin.avatarReports.dismiss')}</button>
          </>
        ) : r.status === 'dismissed' && <button type="button" disabled={busy} onClick={() => onReview(r, 'open')} className={btn.quiet}>{t('admin.avatarReports.reopen')}</button>}
      </div>
    </li>
  );
};

/**
 * One reported comment (backend commentReports.ts): who wrote it on which
 * song, the words as they were reported and the recording while the comment
 * is there, who reported it, and Remove comment (it settles every open
 * report on that comment) or Dismiss.
 */
const CommentReportRow = ({ report: r, busy, onRemove, onReview }: {
  report: AdminCommentReport; busy: boolean; onRemove: (r: AdminCommentReport) => void; onReview: (r: AdminCommentReport, status: 'dismissed' | 'open') => void;
}) => {
  const { t } = useTranslation();
  const ago = useAgo();
  const song = r.title ? `${r.artist ?? ''}${r.artist ? ' – ' : ''}${r.title}` : r.songId;
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-3 sm:px-4 py-3" data-testid="comment-report">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <Avatar username={r.username} src={r.avatar} size={36} />
        <div className="min-w-0 flex-1">
          <div className="text-sm">
            <Link to={`/u/${encodeURIComponent(r.username)}`} className="text-white hover:text-white hover:underline decoration-white/30 underline-offset-4 font-semibold">{r.username}</Link>
            <span className="text-white/45"> · </span>
            <Link to={`/sing/${r.songId}`} className="text-white/70 hover:text-white hover:underline decoration-white/30 underline-offset-4">{song}</Link>
            {r.openForComment > 1 && r.status === 'open' && <span className="text-xs text-amber-300"> · {t('admin.commentReports.openForComment', { count: r.openForComment })}</span>}
          </div>
          {r.text && <p className="mt-1 text-sm text-white/85 whitespace-pre-line break-words">{r.text}</p>}
          {r.voice
            ? <VoicePlayer src={`${apiUrl}${r.voice.url}`} seconds={r.voice.seconds} peaks={r.voice.peaks} className="mt-1.5" />
            : r.hadVoice && <p className="mt-1 text-xs text-white/45">{t('admin.commentReports.voiceGone')}</p>}
          <div className="mt-1 text-xs text-white/55">
            {t('admin.avatarReports.by', { name: r.reporter ?? t('admin.plays.guest') })} · {ago(r.createdAt)}
          </div>
          {!r.stillThere && r.status === 'open' && <div className="text-xs text-white/45">{t('admin.commentReports.gone')}</div>}
          {r.status !== 'open' && (
            <div className="text-xs text-white/45">
              {r.status === 'removed' && !r.reviewedBy
                ? t('admin.commentReports.was.deleted', { time: r.reviewedAt ? ago(r.reviewedAt) : '' })
                : t(`admin.avatarReports.was.${r.status}`, { name: r.reviewedBy ?? '?', time: r.reviewedAt ? ago(r.reviewedAt) : '' })}
            </div>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        {r.status === 'open' ? (
          <>
            {r.stillThere && <button type="button" disabled={busy} onClick={() => onRemove(r)} className={btn.danger}>{t('admin.commentReports.remove')}</button>}
            <button type="button" disabled={busy} onClick={() => onReview(r, 'dismissed')} className={btn.quiet}>{t('admin.avatarReports.dismiss')}</button>
          </>
        ) : r.status === 'dismissed' && <button type="button" disabled={busy} onClick={() => onReview(r, 'open')} className={btn.quiet}>{t('admin.avatarReports.reopen')}</button>}
      </div>
    </li>
  );
};

/**
 * One reported person (backend userReports.ts): who, what it is about (their
 * name or how they behave), the name they had then if it changed since, who
 * reported them, and Mark resolved (something was done: a comment or picture
 * removed, the account deleted under Accounts) or Dismiss.
 */
const UserReportRow = ({ report: r, busy, onReview }: { report: AdminUserReport; busy: boolean; onReview: (r: AdminUserReport, status: UserReportStatus) => void }) => {
  const { t } = useTranslation();
  const ago = useAgo();
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-3 sm:px-4 py-3" data-testid="user-report">
      <div className="flex items-center gap-3 min-w-0">
        <Avatar username={r.username} src={r.avatar} size={48} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link to={`/u/${encodeURIComponent(r.username)}`} className="text-white hover:text-white hover:underline decoration-white/30 underline-offset-4 font-semibold truncate">{r.username}</Link>
            <Badge tone={r.reason === 'name' ? 'yellow' : 'magenta'}>{t(`admin.userReports.reason.${r.reason}`)}</Badge>
            {r.openForUser > 1 && r.status === 'open' && <span className="text-xs text-amber-300">{t('admin.avatarReports.openForUser', { count: r.openForUser })}</span>}
          </div>
          {r.reportedAs !== r.username && <div className="text-xs text-white/55">{t('admin.userReports.reportedAs', { name: r.reportedAs })}</div>}
          <div className="text-xs text-white/55">
            {t('admin.avatarReports.by', { name: r.reporter ?? t('admin.plays.guest') })} · {ago(r.createdAt)}
          </div>
          {r.status !== 'open' && <div className="text-xs text-white/45">{t(`admin.reports.was.${r.status}`, { name: r.reviewedBy ?? '?', time: r.reviewedAt ? ago(r.reviewedAt) : '' })}</div>}
        </div>
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        {r.status === 'open' ? (
          <>
            <button type="button" disabled={busy} onClick={() => onReview(r, 'resolved')} className={btn.primary}>{t('admin.reports.resolve')}</button>
            <button type="button" disabled={busy} onClick={() => onReview(r, 'dismissed')} className={btn.quiet}>{t('admin.reports.dismiss')}</button>
          </>
        ) : <button type="button" disabled={busy} onClick={() => onReview(r, 'open')} className={btn.quiet}>{t('admin.reports.reopen')}</button>}
      </div>
    </li>
  );
};

/** `openReports` / `openAvatarReports` / `openCommentReports` / `openUserReports`: the overview's counts of open ones (useStatusList) */
const AdminInbox = ({ openReports, openAvatarReports, openCommentReports, openUserReports, waitingTesters, iosSignups, actions }: {
  openReports: number | undefined; openAvatarReports: number | undefined; openCommentReports: number | undefined; openUserReports: number | undefined;
  waitingTesters: number | undefined; iosSignups: number | undefined; actions: AdminActions;
}) => {
  const { t } = useTranslation();
  const { busy, run, say, fail } = actions;
  const reports = useStatusList<AdminSongReport, SongReportStatus>(getAdminReports, 'open', openReports, actions);
  const avatarReports = useStatusList<AdminAvatarReport, AvatarReportStatus>(getAdminAvatarReports, 'open', openAvatarReports, actions);
  const commentReports = useStatusList<AdminCommentReport, CommentReportStatus>(getAdminCommentReports, 'open', openCommentReports, actions);
  const userReports = useStatusList<AdminUserReport, UserReportStatus>(getAdminUserReports, 'open', openUserReports, actions);

  /** Does it, says so, and reads the list again */
  const settle = (action: () => Promise<unknown>, said: string, reload: () => Promise<void>) => run(async () => {
    await action();
    say(said);
    await reload();
  });

  const reviewReport = (r: AdminSongReport, status: SongReportStatus, tell?: ReportTell) => settle(
    () => adminReviewReport(r.id, status, tell?.reply, Boolean(tell)),
    t(`admin.reports.marked.${tell && status === 'resolved' ? 'resolvedNotify' : status}`, { title: r.title ?? r.songId }), reports.reload);

  const reviewAvatarReport = (r: AdminAvatarReport, status: 'dismissed' | 'open') => settle(
    () => adminReviewAvatarReport(r.id, status), t(`admin.avatarReports.marked.${status}`, { username: r.username }), avatarReports.reload);
  const removeReportedAvatar = (r: AdminAvatarReport) => {
    if (!window.confirm(t('admin.users.removeAvatarConfirm', { username: r.username }))) return;
    settle(() => adminRemoveAvatar(r.userId), t('admin.users.avatarRemoved', { username: r.username }), avatarReports.reload);
  };

  const reviewCommentReport = (r: AdminCommentReport, status: 'dismissed' | 'open') => settle(
    () => adminReviewCommentReport(r.id, status), t(`admin.commentReports.marked.${status}`, { username: r.username }), commentReports.reload);
  const removeReportedComment = (r: AdminCommentReport) => {
    if (!window.confirm(t('admin.commentReports.removeConfirm', { username: r.username }))) return;
    settle(() => adminRemoveComment(r.commentId), t('admin.commentReports.removed', { username: r.username }), commentReports.reload);
  };

  const reviewUserReport = (r: AdminUserReport, status: UserReportStatus) => settle(
    () => adminReviewUserReport(r.id, status), t(`admin.userReports.marked.${status}`, { username: r.username }), userReports.reload);

  const reportStatus = (s: SongReportStatus) => t(`admin.reports.status.${s}`);
  const removalStatus = (s: AvatarReportStatus) => t(`admin.avatarReports.status.${s}`);

  return (
    <>
      <StatusSection texts="admin.reports" label={reportStatus} statuses={['open', 'resolved', 'dismissed']} of={reports} busy={busy}>
        {r => <ReportRow key={r.id} report={r} busy={busy} onReview={reviewReport} />}
      </StatusSection>

      <StatusSection texts="admin.avatarReports" label={removalStatus} statuses={['open', 'removed', 'dismissed']} of={avatarReports} busy={busy}>
        {r => <AvatarReportRow key={r.id} report={r} busy={busy} onRemove={removeReportedAvatar} onReview={reviewAvatarReport} />}
      </StatusSection>

      <StatusSection texts="admin.commentReports" label={removalStatus} statuses={['open', 'removed', 'dismissed']} of={commentReports} busy={busy}>
        {r => <CommentReportRow key={r.id} report={r} busy={busy} onRemove={removeReportedComment} onReview={reviewCommentReport} />}
      </StatusSection>

      <StatusSection texts="admin.userReports" label={reportStatus} statuses={['open', 'resolved', 'dismissed']} of={userReports} busy={busy}>
        {r => <UserReportRow key={r.id} report={r} busy={busy} onReview={reviewUserReport} />}
      </StatusSection>

      <AdminAppSignups platform="android" count={waitingTesters} actions={actions} />

      <AdminAppSignups platform="ios" count={iosSignups} actions={actions} />

      <AdminFeedback onError={fail} />
    </>
  );
};

export default AdminInbox;
