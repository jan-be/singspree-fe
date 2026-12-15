import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Avatar from './Avatar';
import VoicePlayer from './VoicePlayer';
import { btn, Section, Hint, Loading, list, useAgo, type AdminActions } from './AdminParts';
import { apiUrl } from '../GlobalConsts';
import { getAdminComments, adminRemoveComment } from '../logic/authApi';
import type { AdminComment } from '../logic/authApi';

/**
 * /admin's Recent comments tab: the latest comments of all songs (backend
 * songSocial.ts recent, GET /admin/comments), replies among them, newest
 * first. Who wrote what on which song (the song's name opens the comment on
 * its page), a voice comment's recording, its likes and replies, and Remove
 * comment as in the inbox (DELETE /admin/comments/:id: its replies go with
 * it, and every open report on it is settled).
 */
const PAGE = 20;

type Loaded = { rows: AdminComment[]; hasMore: boolean };

const CommentRow = ({ comment: c, busy, onRemove }: { comment: AdminComment; busy: boolean; onRemove: (c: AdminComment) => void }) => {
  const { t } = useTranslation();
  const ago = useAgo();
  const song = c.title ? `${c.artist ?? ''}${c.artist ? ' – ' : ''}${c.title}` : c.songId;
  const facts = [
    ago(c.createdAt),
    c.likes > 0 ? t('admin.comments.likes', { count: c.likes }) : null,
    c.replies > 0 ? t('watch.replies', { count: c.replies }) : null,
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-3 sm:px-4 py-3" data-testid="admin-comment">
      {/* (its basis: on a phone the button goes under the words instead of squeezing them) */}
      <div className="flex items-start gap-3 min-w-0 flex-1 basis-64">
        <Avatar username={c.username} src={c.avatar} size={36} />
        <div className="min-w-0 flex-1">
          <div className="text-sm">
            <Link to={`/u/${encodeURIComponent(c.username)}`} className="text-white hover:text-white hover:underline decoration-white/30 underline-offset-4 font-semibold">{c.username}</Link>
            <span className="text-white/45"> · </span>
            <Link to={`/sing/${c.songId}?c=${c.id}`} className="text-white/70 hover:text-white hover:underline decoration-white/30 underline-offset-4">{song}</Link>
            {c.openReports > 0 && <span className="text-xs text-amber-300"> · {t('admin.comments.reported', { count: c.openReports })}</span>}
          </div>
          {c.parentId && <div className="text-xs text-white/45">{c.replyTo ? t('admin.comments.replyTo', { name: c.replyTo }) : t('admin.comments.reply')}</div>}
          {c.text && <p className="mt-1 text-sm text-white/85 whitespace-pre-line break-words">{c.text}</p>}
          {c.voice && <VoicePlayer src={`${apiUrl}${c.voice.url}`} seconds={c.voice.seconds} peaks={c.voice.peaks} className="mt-1.5" />}
          <div className="mt-1 text-xs text-white/55">{facts.join(' · ')}</div>
        </div>
      </div>
      <button type="button" disabled={busy} onClick={() => onRemove(c)} className={`${btn.danger} flex-shrink-0 ml-12 sm:ml-0`}>{t('admin.commentReports.remove')}</button>
    </li>
  );
};

const AdminComments = ({ actions }: { actions: AdminActions }) => {
  const { t } = useTranslation();
  const { busy, run, say, fail } = actions;
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  const load = useCallback(() => getAdminComments(0, PAGE)
    .then(p => setLoaded({ rows: p.data, hasMore: p.hasMore }))
    .catch(fail), [fail]);
  useEffect(() => { load(); }, [load]);

  // (a comment written since the page before pushes one of its rows onto the next: each is kept once)
  const more = (rows: AdminComment[]) => run(async () => {
    const p = await getAdminComments(rows.length, PAGE);
    setLoaded(s => s && { rows: [...s.rows, ...p.data.filter(c => !s.rows.some(r => r.id === c.id))], hasMore: p.hasMore });
  });

  const remove = (c: AdminComment) => {
    if (!window.confirm(t('admin.commentReports.removeConfirm', { username: c.username }))) return;
    run(async () => {
      await adminRemoveComment(c.id);
      say(t('admin.commentReports.removed', { username: c.username }));
      // its replies went with it; the list keeps its place
      setLoaded(s => s && { ...s, rows: s.rows.filter(r => r.id !== c.id && r.parentId !== c.id) });
    });
  };

  return (
    <Section title={t('admin.comments.title')}>
      <Hint>{t('admin.comments.hint')}</Hint>
      {!loaded
        ? <Loading>{t('sections.loading')}</Loading>
        : (
          <ul className={list}>
            {loaded.rows.length === 0 && <li className="px-4 py-3 text-sm text-white/45">{t('admin.comments.none')}</li>}
            {loaded.rows.map(c => <CommentRow key={c.id} comment={c} busy={busy} onRemove={remove} />)}
          </ul>
        )}
      {loaded?.hasMore && <button type="button" disabled={busy} onClick={() => more(loaded.rows)} className={`${btn.quiet} mt-3`}>{t('admin.showMore')}</button>}
    </Section>
  );
};

export default AdminComments;
