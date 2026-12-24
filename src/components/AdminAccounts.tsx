import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Avatar from './Avatar';
import { btn, StatTile, Section, Badge, PagedList, useAgo, type AdminActions } from './AdminParts';
import { appendPage, type LoadedRows } from '../logic/adminPlays';
import { deviceLabel } from '../logic/deviceLabel';
import { getAdminUsers, adminSetAdmin, adminRevokeSessions, adminDeleteUser, adminRemoveAvatar } from '../logic/authApi';
import type { AdminOverview, AdminUser } from '../logic/authApi';

/**
 * /admin's accounts: how many can sign in which way, then the newest ones, or
 * those a search finds, each with its numbers and the buttons that go with it
 * (admin or not, sign out everywhere, take the picture down, delete).
 */

/** What the buttons on an account in the list do */
type UserAction = 'admin' | 'signout' | 'avatar' | 'delete';

/** The accounts found, and what was searched for ('': the newest) */
type Found = LoadedRows<AdminUser> & { q: string };

const PAGE = 20;

/** One account with its numbers and its buttons (none on yourself); a picture can be taken down (moderation). */
const UserRow = ({ u, isMe, busy, onAct }: { u: AdminUser; isMe: boolean; busy: boolean; onAct: (what: UserAction, u: AdminUser) => void }) => {
  const { t } = useTranslation();
  const ago = useAgo();
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-3 sm:px-4 py-3 hover:bg-white/[0.04] transition-colors">
      <div className="flex items-center gap-3 min-w-0">
        {/* Larger than elsewhere, so a picture can be judged from here */}
        <Avatar username={u.username} src={u.avatar} size={40} />
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Link to={`/u/${encodeURIComponent(u.username)}`} className="text-white hover:text-white hover:underline decoration-white/30 underline-offset-4 font-semibold truncate">{u.username}</Link>
            {u.isAdmin && <Badge tone="magenta">{t('admin.users.admin')}</Badge>}
            {isMe && <Badge>{t('admin.users.you')}</Badge>}
            {!u.verified && <Badge tone="yellow">{t('admin.users.unverified')}</Badge>}
          </div>
          <div className="text-xs text-white/60 truncate">{u.email ?? '—'} · #{u.id}</div>
          <div className="text-xs text-white/40">
            {t('admin.users.joined', { time: ago(u.createdAt) })}
            {' · '}{u.lastLoginAt ? t('admin.users.lastLogin', { time: ago(u.lastLoginAt) }) : t('admin.users.neverSignedIn')}
            {' · '}{t('admin.users.scores', { count: u.scores ?? 0 })}
            {' · '}{t('admin.users.playsAsName', { count: u.playsAsName ?? 0 })}
            {' · '}{t('admin.users.passkeys', { count: u.passkeys })}
            {u.hasPassword ? ` · ${t('admin.users.password')}` : ''}
            {u.hasGoogle ? ` · ${t('admin.users.google')}` : ''}
            {u.userAgent ? ` · ${deviceLabel(u.userAgent, u.os)}` : ''}
          </div>
        </div>
      </div>
      {!isMe && (
        <div className="flex items-center gap-1.5 sm:gap-2 max-w-full sm:flex-shrink-0 flex-wrap">
          <button type="button" disabled={busy} onClick={() => onAct('admin', u)} className={btn.quiet}>{u.isAdmin ? t('admin.users.removeAdmin') : t('admin.users.makeAdmin')}</button>
          <button type="button" disabled={busy} onClick={() => onAct('signout', u)} className={btn.quiet}>{t('admin.users.signOut')}</button>
          {u.avatar && <button type="button" disabled={busy} onClick={() => onAct('avatar', u)} className={btn.danger}>{t('admin.users.removeAvatar')}</button>}
          <button type="button" disabled={busy} onClick={() => onAct('delete', u)} className={btn.danger}>{t('admin.users.delete')}</button>
        </div>
      )}
    </li>
  );
};

/** `myId`: the signed-in admin's account (its row has no buttons); `overview`: the page's numbers, for the tiles */
const AdminAccounts = ({ myId, overview, actions }: { myId: number; overview: AdminOverview | null; actions: AdminActions }) => {
  const { t } = useTranslation();
  const { busy, run, say, fail } = actions;
  const [users, setUsers] = useState<Found | null>(null);
  const [params] = useSearchParams();
  const [q, setQ] = useState(() => params.get('q') ?? ''); // (?q=: the Account button on a play in the overview)

  useEffect(() => {
    let active = true; // (until a newer term: an older one's answer may come in after it)
    const term = q.trim();
    const timer = setTimeout(() => getAdminUsers(term, 0, PAGE)
      .then(p => { if (active) setUsers({ rows: p.data, hasMore: p.hasMore, q: term }); })
      .catch(fail), term ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [q, fail]);

  const moreUsers = (loaded: Found) => run(async () => {
    const p = await getAdminUsers(loaded.q, loaded.rows.length, PAGE);
    setUsers(s => (s === loaded ? { ...appendPage(loaded, p), q: loaded.q } : s));
  });

  // (the accounts' buttons are in the loaded list)
  const act = (what: UserAction, u: AdminUser) => {
    const replace = (next: AdminUser) => setUsers(s => s && { ...s, rows: s.rows.map(r => (r.id === u.id ? next : r)) });
    if (what === 'admin') {
      if (!window.confirm(t(u.isAdmin ? 'admin.users.removeAdminConfirm' : 'admin.users.makeAdminConfirm', { username: u.username }))) return;
      run(async () => {
        replace((await adminSetAdmin(u.id, !u.isAdmin)) ?? { ...u, isAdmin: !u.isAdmin });
        say(t(u.isAdmin ? 'admin.users.adminRemoved' : 'admin.users.adminMade', { username: u.username }));
      });
    } else if (what === 'signout') {
      run(async () => {
        await adminRevokeSessions(u.id);
        say(t('admin.users.signedOut', { username: u.username }));
      });
    } else if (what === 'avatar') {
      if (!window.confirm(t('admin.users.removeAvatarConfirm', { username: u.username }))) return;
      run(async () => {
        await adminRemoveAvatar(u.id);
        replace({ ...u, avatar: null });
        say(t('admin.users.avatarRemoved', { username: u.username }));
      });
    } else if (what === 'delete') {
      if (!window.confirm(t('admin.users.deleteConfirm', { username: u.username }))) return;
      run(async () => {
        await adminDeleteUser(u.id);
        setUsers(s => s && { ...s, rows: s.rows.filter(r => r.id !== u.id) });
        say(t('admin.users.deleted', { username: u.username }));
      });
    }
  };

  return (
    <>
      {overview && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          <StatTile label={t('admin.stats.signInCode')} value={overview.usersCodeOnly ?? 0} />
          <StatTile label={t('admin.stats.signInPasskey')} value={overview.usersPasskey ?? 0} />
          <StatTile label={t('admin.stats.signInPassword')} value={overview.usersPassword ?? 0} />
          <StatTile label={t('admin.stats.signInGoogle')} value={overview.usersGoogle ?? 0} />
        </div>
      )}
      <Section title={t('admin.users.title')} aside={<span className="text-xs text-white/40">{users?.q ? '' : t('admin.users.newest')}</span>}>
        <input
          type="search"
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={t('admin.users.search')}
          className="field h-11 px-4 mb-3 text-sm"
          autoComplete="off"
        />
        <PagedList page={users} empty={t('admin.users.none')} busy={busy} onMore={moreUsers}>
          {u => <UserRow key={u.id} u={u} isMe={u.id === myId} busy={busy} onAct={act} />}
        </PagedList>
      </Section>
    </>
  );
};

export default AdminAccounts;
