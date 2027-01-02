import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import WrapperPage from './WrapperPage';
import Avatar from '../components/Avatar';
import { useAvatarEditor } from '../components/AvatarEditor';
import { BlockedList } from '../components/BlockedPeople';
import { BellIcon, BellOffIcon, GlobeIcon, LockIcon, MailIcon, DuetIcon as FriendsIcon } from '../components/Icons';
import { HEADER_PICTURE, NoteLine, PageHeader, Section, TrashIcon, btn, hint, input, label, name as settingName, panelBox, sm, useDate, useSecondClick, type Note } from '../components/ProfileParts';
import { PRIVACY_SECTIONS, STATS_VISIBILITY, privacyOf } from '../logic/statsPrivacy';
import { NOTIFY_LEVELS, NOTIFY_TOPICS, notifyOf, type NotifyLevel, type NotifyTopic } from '../logic/notifyPrefs';
import { useAuth } from '../logic/AuthContext';
import { renamePartySession } from '../logic/partySession';
import {
  registerPasskey, deletePasskey, updateAccount, deleteAccount, isCancelled, startEmailChange, verifyEmailChange,
  getSignInProviders, startGoogle, disconnectGoogle,
} from '../logic/authApi';
import { appDomain } from '../GlobalConsts';
import { inTvApp } from '../logic/tvApp';
import { deleteAllTakes, savesRecordings } from '../logic/takes';
import { errorMessage } from '../components/SignInDialog';
import { useChartOffer } from '../logic/useChartOffer';
import { getChartQuota, type ChartQuota } from '../logic/chartJobs';
import { ProductHuntLogo } from '../components/ProductHuntBanner';
import type { Me } from '../logic/authApi';
import type { PrivacySection as PrivacyPart, Visibility } from '../logic/statsPrivacy';

/**
 * Your settings (/settings): who sees which part of your profile and your
 * recordings, what we tell you and how (#notifications, where our e-mails'
 * "Notification settings" button leads), your account, and what is still being tried out. The profile
 * itself (/u/<you>, ProfilePage) looks the way others see it.
 */

type AvatarEditor = ReturnType<typeof useAvatarEditor>;

/** Something on its way to the server: `busy` until it is there, then a note of how it went (`done`, or the error) */
const useSaving = () => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true); setNote(null);
    try {
      await fn();
      if (done) setNote({ text: done });
    } catch (e) { setNote({ text: errorMessage(t, e), error: true }); } finally { setBusy(false); }
  };
  return { busy, note, setNote, run };
};

/** One row of the privacy and notification panels: what it is about, and the one of a few values it has. `off`: a value not to be picked (one it somehow has already stays usable) */
const ChoiceRow = <V extends string>({ id, title, text, values, value, busy, off, label: nameOf, icons, onPick, ...data }: {
  id: string; title: string; text: string; values: V[]; value: V; busy: boolean; off?: V; label: (v: V) => string;
  icons: Record<V, React.ComponentType<{ size?: number }>>; onPick: (v: V) => void;
}) => (
  <div {...data} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 py-3 first:pt-1 last:pb-1">
    <div className="min-w-0">
      <div id={id} className={settingName}>{title}</div>
      <div className={`${hint} mt-0.5`}>{text}</div>
    </div>
    <div role="radiogroup" aria-labelledby={id} className="inline-flex self-start sm:self-auto flex-shrink-0 rounded-full bg-white/[0.06] border border-white/10 p-0.5">
      {values.map(v => {
        const Icon: React.ComponentType<{ size?: number }> = icons[v];
        const on = value === v;
        const disabled = busy || (v === off && !on);
        return (
          <label key={v} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-white/70 ${
            on ? 'fill-hot shadow-none text-white' : 'text-white/60 hover:text-white'} ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
            <input type="radio" name={id} value={v} checked={on} disabled={disabled} onChange={() => onPick(v)} className="sr-only" />
            <Icon size={13} />{nameOf(v)}
          </label>
        );
      })}
    </div>
  </div>
);

// ── Privacy ────────────────────────────────────────────────────────────

const PRIVACY_ICONS = { public: GlobeIcon, friends: FriendsIcon, private: LockIcon };
// The privacy panel's rows: the names the profile itself gives those parts
const SECTION_LABELS: Record<PrivacyPart, string> = { stats: 'privacy.numbers', best: 'profile.bestSongs', achievements: 'achievements.title', recent: 'profile.recent', recordings: 'privacy.recordingsLabel' };

/**
 * Who sees each part of your profile: everyone, friends, or only you
 * (logic/statsPrivacy.ts). Saved as soon as one is picked. The score you
 * sing in a party is the party's either way, which the note under the
 * choice says. Then your recordings: whether your singing is
 * recorded (logic/takes.ts) and deleting all of them.
 */
const PrivacySection = () => {
  const { t } = useTranslation();
  const { user, setUser } = useAuth();
  const { busy, note, run } = useSaving();
  const takes = useSaving();
  const saveRecordings = savesRecordings(user);
  const confirmAll = useSecondClick();
  const settings = privacyOf(user);

  // Every recording of yours, also those of plays that saved no score (too short to count)
  const deleteRecordings = () => takes.run(async () => {
    const count = await deleteAllTakes();
    takes.setNote({ text: t('privacy.recordingsDeleted', { count }) });
  });

  const choose = (section: PrivacyPart, value: Visibility) =>
    run(async () => { setUser(await updateAccount({ privacy: { [section]: value } })); }, t('privacy.saved'));

  return (
    <Section id="privacy" title={t('privacy.title')}>
      <div className={panelBox}>
        <div className="flex items-center justify-between gap-3 mb-3 min-h-5">
          <div className={label}>{t('privacy.whoSees')}</div>
          <NoteLine note={note} className="" />
        </div>
        {/* Each part of the profile on its own: everyone, friends, or you alone */}
        <div className="divide-y divide-white/[0.07]">
          {PRIVACY_SECTIONS.map(key => (
            <ChoiceRow
              key={key} data-privacy-section={key} id={`privacy-${key}`} title={t(SECTION_LABELS[key])} text={t(`privacy.sectionHint.${key}`)}
              values={STATS_VISIBILITY} value={settings[key]} busy={busy} label={v => t(`privacy.${v}`)} icons={PRIVACY_ICONS} onPick={v => choose(key, v)}
            />
          ))}
        </div>
        <p className={`${hint} mt-3`}>{t('privacy.partyNote')}</p>

        {/* The account's, wherever it sings (guests, who cannot come here, have theirs in the microphone panel) */}
        <div className="mt-5 pt-4 border-t border-white/10 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div id="settings-save-recordings" className={settingName}>{t('mic.saveRecordings')}</div>
            <p id="settings-save-recordings-hint" className={`${hint} mt-0.5`}>{t('settings.saveRecordingsHint')}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={saveRecordings}
            aria-labelledby="settings-save-recordings"
            aria-describedby="settings-save-recordings-hint"
            disabled={busy}
            data-save-recordings=""
            onClick={() => run(async () => { setUser(await updateAccount({ saveRecordings: !saveRecordings })); }, t('privacy.saved'))}
            className="switch flex-shrink-0 mt-0.5"
          />
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <button type="button" onClick={() => confirmAll.press(deleteRecordings)} disabled={takes.busy} data-delete-all-takes="" aria-pressed={confirmAll.armed}
            className={`${sm(btn.danger)} ${confirmAll.armed ? 'text-red-200 bg-red-500/15 border-red-400/40 animate-pulse' : ''}`}>
            <TrashIcon />{confirmAll.armed ? t('privacy.deleteRecordingsConfirm') : t('privacy.deleteRecordings')}
          </button>
          <NoteLine note={takes.note} className="flex-shrink-0" />
        </div>
      </div>
    </Section>
  );
};

// ── Notifications ──────────────────────────────────────────────────────

const NOTIFY_ICONS = { none: BellOffIcon, site: BellIcon, email: MailIcon };
// The topics' names: achievements as the profile calls them
const TOPIC_LABELS: Record<NotifyTopic, string> = { reports: 'notify.topic.reports', achievements: 'achievements.title', news: 'notify.topic.news' };

/**
 * What we tell you, and how (logic/notifyPrefs.ts): for each topic nothing,
 * the bell on the site, or the bell and an e-mail. Saved as soon as one is
 * picked, like the privacy choices above. An account without an address
 * cannot pick e-mail; the note under the choices says where to add one.
 */
const NotificationsSection = () => {
  const { t } = useTranslation();
  const { user, setUser } = useAuth();
  const { busy, note, run } = useSaving();
  const settings = notifyOf(user);
  const noAddress = !user?.email;

  const choose = (topic: NotifyTopic, value: NotifyLevel) =>
    run(async () => { setUser(await updateAccount({ notify: { [topic]: value } })); }, t('privacy.saved'));

  return (
    <Section id="notifications" title={t('notifications.title')}>
      <div className={panelBox}>
        <div className="flex items-center justify-between gap-3 mb-3 min-h-5">
          <div className={label}>{t('notify.what')}</div>
          <NoteLine note={note} className="" />
        </div>
        <div className="divide-y divide-white/[0.07]">
          {NOTIFY_TOPICS.map(topic => (
            <ChoiceRow
              key={topic} data-notify-topic={topic} id={`notify-${topic}`} title={t(TOPIC_LABELS[topic])} text={t(`notify.hint.${topic}`)}
              values={NOTIFY_LEVELS} value={settings[topic]} busy={busy} off={noAddress ? 'email' : undefined}
              label={v => t(`notify.${v}`)} icons={NOTIFY_ICONS} onPick={v => choose(topic, v)}
            />
          ))}
        </div>
        <p className={`${hint} mt-3`}>{t(noAddress ? "notify.noAddress" : "notify.emailNote", { account: t("profile.account") })}</p>
      </div>
    </Section>
  );
};

// ── Account ────────────────────────────────────────────────────────────

/**
 * Your picture in the account panel: the circle as others see it, and the
 * buttons to add, change or remove it (the profile's header opens the same
 * editor from its picture).
 */
const PictureRow = ({ user, editor, note }: { user: Me; editor: AvatarEditor; note: Note | null }) => {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-4">
      <Avatar username={user.username} src={user.avatar} size={56} />
      <div className="min-w-0 flex-1">
        <div className={label}>{t('avatar.title')}</div>
        <div className="flex flex-wrap gap-2 mt-2">
          <button type="button" disabled={editor.busy} onClick={editor.choose} className={sm(user.avatar ? btn.quiet : btn.primary)}>
            {user.avatar ? t('avatar.change') : t('avatar.add')}
          </button>
          {user.avatar && <button type="button" disabled={editor.busy} onClick={editor.remove} className={sm(btn.danger)}>{t('avatar.remove')}</button>}
        </div>
        <p className={`${hint} mt-1.5`}>{t('avatar.hint')}</p>
        <NoteLine note={note} />
      </div>
    </div>
  );
};

const rowTop = 'pt-6 border-t border-white/[0.07]';

/**
 * Your address, and changing it: the new one counts once the code mailed to it
 * is typed in here. The old one hears of it, and other devices are signed out.
 */
const EmailRow = ({ user }: { user: Me }) => {
  const { t, i18n } = useTranslation();
  const { setUser } = useAuth();
  const [step, setStep] = useState<'shown' | 'address' | 'code'>('shown');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const { busy, note, setNote, run } = useSaving();
  const back = () => { setStep('shown'); setEmail(''); setCode(''); setDevCode(null); setNote(null); };
  const cancel = <button type="button" onClick={back} disabled={busy} className={btn.quiet}>{t('avatar.cancel')}</button>;
  return (
    <div className={rowTop} data-email-row="">
      <div className={label}>{t('auth.email')}</div>
      {step === 'shown' && (
        <div className="flex items-center justify-between gap-3 mt-1">
          <div className="text-sm text-white truncate">{user.email ?? t('settings.noEmail')}</div>
          <button type="button" onClick={() => { setNote(null); setStep('address'); }} className={sm(btn.quiet)}>{t('settings.changeEmail')}</button>
        </div>
      )}
      {step === 'address' && (
        <form className="mt-1.5" onSubmit={e => { e.preventDefault(); run(async () => { setDevCode((await startEmailChange(email.trim(), i18n.language)).devCode ?? null); setStep('code'); }); }}>
          <div className="flex flex-wrap gap-2">
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={t('settings.newEmail')} aria-label={t('settings.newEmail')} autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={254} autoFocus className={`${input} flex-1 min-w-48`} />
            <button type="submit" disabled={busy || !email.trim()} className={btn.quiet}>{t('settings.sendCode')}</button>
            {cancel}
          </div>
          <p className={`${hint} mt-1.5`}>{t('settings.emailHint')}</p>
        </form>
      )}
      {step === 'code' && (
        <form className="mt-1.5" onSubmit={e => { e.preventDefault(); run(async () => { const updated = await verifyEmailChange(email.trim(), code, i18n.language); setUser(updated); back(); }, t('settings.emailChanged')); }}>
          <p className="text-sm text-white">{t('auth.codeSentTo', { email: email.trim() })}</p>
          {devCode && <p className="text-xs text-amber-300/80 mt-1">{t('auth.devCode', { code: devCode })}</p>}
          <div className="flex flex-wrap gap-2 mt-2">
            <input type="text" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder={t('auth.code')} aria-label={t('auth.code')} inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus className={`${input} flex-1 min-w-32 font-mono tracking-[0.3em]`} />
            <button type="submit" disabled={busy || code.length !== 6} className={btn.quiet}>{t('settings.confirmEmail')}</button>
            {cancel}
          </div>
        </form>
      )}
      <NoteLine note={note} />
    </div>
  );
};

/** The Google account that signs in here, where the server has that (backend googleSignIn.ts) */
const GoogleRow = ({ user }: { user: Me }) => {
  const { t } = useTranslation();
  const { setUser } = useAuth();
  const [offered, setOffered] = useState(false);
  const [params, setParams] = useSearchParams();
  const { busy, note, setNote, run } = useSaving();
  // (connecting one is not offered in the Fire TV app: Google refuses to sign in inside a WebView)
  useEffect(() => { getSignInProviders().then(p => setOffered(p.google && !inTvApp())).catch(() => {}); }, []);
  // Back from Google: how it went, once, and off the address
  useEffect(() => {
    const why = params.get('google_error');
    if (!why && !params.get('google')) return;
    setNote(why ? { text: t(`auth.errors.google_${why}`, { defaultValue: t('auth.errors.google_failed') }), error: true } : { text: t('settings.googleConnected') });
    setParams(p => { const n = new URLSearchParams(p); n.delete('google'); n.delete('google_error'); return n; }, { replace: true });
  }, [params, setParams, setNote, t]);
  if (!offered && !user.google) return null;
  return (
    <div className={rowTop} data-google-row="">
      <div className={label}>Google</div>
      <div className="flex items-center justify-between gap-3 mt-1">
        <div className={`text-sm truncate ${user.google ? 'text-white' : 'text-white/60'}`}>{user.google ? (user.google.email ?? t('settings.googleOn')) : t('settings.googleOff')}</div>
        {user.google
          ? <button type="button" disabled={busy} onClick={() => run(async () => { setUser(await disconnectGoogle()); })} className={sm(btn.danger)}>{t('settings.googleDisconnect')}</button>
          : <button type="button" disabled={busy} onClick={() => run(() => startGoogle({ next: '/settings', link: true }))} className={sm(btn.quiet)}>{t('settings.googleConnect')}</button>}
      </div>
      <NoteLine note={note} />
    </div>
  );
};

/** `user`: the signed-in account */
const AccountSection = ({ user, editor, avatarNote, onDeleted }: { user: Me; editor: AvatarEditor; avatarNote: Note | null; onDeleted: () => void }) => {
  const { t } = useTranslation();
  const fmt = useDate();
  const navigate = useNavigate();
  const { setUser, refresh, logout } = useAuth();
  const [keyName, setKeyName] = useState('');
  const [busy, setBusy] = useState(false);
  const confirmDelete = useSecondClick();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [next, setNext] = useState('');
  const [name, setName] = useState(user.username);
  const inviteUrl = `https://${appDomain}/u/${encodeURIComponent(user.username)}?add=1`;

  const rename = (e: React.FormEvent) => {
    e.preventDefault();
    const wanted = name.trim();
    if (!wanted || wanted === user.username) return;
    run(async () => {
      const updated = await updateAccount({ username: wanted });
      renamePartySession(user.username, updated.username); // a party this tab is in comes back under the new name
      setUser(updated);
      setMsg(t('profile.displayNameSaved'));
    });
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(null); setMsg(null);
    try { await fn(); } catch (e) { if (!isCancelled(e)) setErr(errorMessage(t, e)); } finally { setBusy(false); }
  };

  const copyInvite = async () => {
    try { await navigator.clipboard.writeText(inviteUrl); setMsg(t('profile.inviteCopied')); }
    catch { window.prompt(t('profile.inviteLink'), inviteUrl); }
  };

  return (
    <Section id="account" title={t('profile.account')} aside={<button type="button" onClick={async () => { await logout(); navigate('/'); }} className={sm(btn.quiet)}>{t('auth.signOut')}</button>}>
      <div className={`${panelBox} space-y-6`}>
        <PictureRow user={user} editor={editor} note={avatarNote} />

        <form className={`space-y-2 ${rowTop}`} onSubmit={rename}>
          <div className={label}>{t('auth.displayName')}</div>
          <div className="flex gap-2">
            <input type="text" value={name} onChange={e => setName(e.target.value)} autoComplete="nickname" autoCapitalize="none" spellCheck={false} maxLength={20} className={input} />
            <button type="submit" disabled={busy || !name.trim() || name.trim() === user.username} className={btn.quiet}>{t('profile.save')}</button>
          </div>
          <p className={hint}>{t('auth.usernameHint')}</p>
        </form>

        <EmailRow user={user} />
        <GoogleRow user={user} />

        <div className={rowTop}>
          <div className={`${label} mb-2`}>{t('profile.passkeys')}</div>
          {user.passkeys.length === 0
            ? <p className="text-sm text-white/60">{t('profile.noPasskeys')}</p>
            : (
              <ul className="rounded-xl border border-white/10 divide-y divide-white/[0.07] overflow-hidden">
                {user.passkeys.map(k => (
                  <li key={k.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                    <div className="min-w-0">
                      <div className="text-white font-medium truncate">{k.name || t('profile.unnamedPasskey')}{k.backedUp ? ' ☁' : ''}</div>
                      <div className={hint}>{k.lastUsedAt ? t('profile.lastUsed', { date: fmt(k.lastUsedAt) }) : t('profile.neverUsed')}</div>
                    </div>
                    <button type="button" disabled={busy} onClick={() => run(async () => { await deletePasskey(k.id); await refresh(); })} className={sm(btn.danger)}>{t('profile.remove')}</button>
                  </li>
                ))}
              </ul>
            )}
          <form className="flex gap-2 mt-3" onSubmit={e => { e.preventDefault(); run(async () => { setUser(await registerPasskey({ name: keyName.trim() })); setKeyName(''); }); }}>
            <input type="text" value={keyName} onChange={e => setKeyName(e.target.value)} placeholder={t('profile.passkeyName')} maxLength={60} className={input} />
            <button type="submit" disabled={busy} className={btn.quiet}>{t('profile.addPasskey')}</button>
          </form>
        </div>

        <form className={`space-y-2 ${rowTop}`} onSubmit={e => { e.preventDefault(); run(async () => { setUser(await updateAccount({ newPassword: next })); setNext(''); setMsg(t('profile.passwordSaved')); }); }}>
          <div className={label}>{user.hasPassword ? t('profile.changePassword') : t('profile.setPassword')}</div>
          <div className="flex gap-2">
            <input type="password" value={next} onChange={e => setNext(e.target.value)} placeholder={t('auth.newPassword')} autoComplete="new-password" minLength={8} className={input} />
            <button type="submit" disabled={busy || next.length < 8} className={btn.quiet}>{t('profile.save')}</button>
          </div>
          <p className={hint}>{t('auth.passwordHint')}</p>
        </form>

        <div className={`${rowTop} flex flex-wrap items-center justify-between gap-x-6 gap-y-2`}>
          <div className="min-w-0">
            <div className={settingName}>{t('profile.inviteLink')}</div>
            <div className={`${hint} mt-0.5`}>{t('profile.inviteHint')}</div>
          </div>
          <button type="button" onClick={copyInvite} className={btn.quiet}>{t('settings.copyInvite')}</button>
        </div>

        {msg && <div className="rounded-xl bg-emerald-400/10 border border-emerald-400/20 px-3.5 py-2.5 text-sm text-emerald-200">{msg}</div>}
        {err && <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-sm text-red-300" role="alert">{err}</div>}

        {/* A second click within 3 seconds deletes; meanwhile it says what that does */}
        <div className={`${rowTop} flex flex-wrap items-center gap-x-3 gap-y-2`}>
          <button
            type="button"
            disabled={busy}
            onClick={() => confirmDelete.press(() => run(async () => { await deleteAccount(); onDeleted(); setUser(null); }))}
            aria-pressed={confirmDelete.armed}
            aria-describedby={confirmDelete.armed ? 'delete-account-warning' : undefined}
            data-delete-account=""
            className={`${sm('btn btn-stop')} ${confirmDelete.armed ? 'animate-pulse' : ''}`}
          >
            {confirmDelete.armed ? t('profile.deleteRecordingConfirm') : t('profile.deleteAccount')}
          </button>
          {confirmDelete.armed && <p id="delete-account-warning" role="alert" className="text-xs text-red-300">{t('profile.deleteConfirm')}</p>}
        </div>
      </div>
    </Section>
  );
};

// ── Blocked people ─────────────────────────────────────────────────────

/**
 * Whom you blocked (logic/blocks.ts), from a comment or a profile: the list,
 * and the way back for each.
 */
const BlockedSection = () => {
  const { t } = useTranslation();
  return (
    <Section id="blocked" title={t('block.title')}>
      <div className={panelBox} data-blocked="">
        <p className={hint}>{t('block.hint')}</p>
        <BlockedList className="mt-3" empty={<p className="mt-3 text-sm text-white/45">{t('block.none')}</p>} />
      </div>
    </Section>
  );
};

// ── AI charts ──────────────────────────────────────────────────────────

/**
 * Your AI charts (made for YouTube videos SingSpree does not have yet,
 * logic/chartJobs.ts): how many are left of the day's (each counts for 24
 * hours, so "the next one" frees up at a time, not at midnight), and until
 * when the Product Hunt bonus of the launch runs, for an account that has it.
 * Only for whoever may make charts.
 */
const AiChartsSection = () => {
  const { t, i18n } = useTranslation();
  const offer = useChartOffer();
  const [quota, setQuota] = useState<ChartQuota | null>(null);
  useEffect(() => {
    if (offer !== 'offer') return undefined;
    let on = true;
    getChartQuota().then(q => { if (on) setQuota(q); }).catch(() => {});
    return () => { on = false; };
  }, [offer]);
  if (offer !== 'offer' || !quota) return null;

  const date = (iso: string) => new Date(iso).toLocaleDateString(i18n.language, { month: 'long', day: 'numeric' });
  const time = (iso: string) => {
    const d = new Date(iso);
    const today = d.toDateString() === new Date().toDateString();
    return d.toLocaleString(i18n.language, today ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  };

  return (
    <Section id="ai-charts" title={t('settings.aiCharts')}>
      <div className={panelBox} data-ai-charts="">
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <div className={settingName}>{t('settings.aiChartsLeft')}</div>
            <p className={`${hint} mt-0.5`}>
              {quota.left === 0 && quota.nextAt ? t('settings.aiChartsNext', { daily: quota.daily, time: time(quota.nextAt) }) : t('settings.aiChartsHint', { daily: quota.daily })}
            </p>
          </div>
          <div className="flex-shrink-0 tabular-nums" data-ai-charts-left={quota.left}>
            <span aria-hidden="true"><span className="text-2xl font-semibold text-white">{quota.left}</span><span className="text-sm text-white/60"> / {quota.daily}</span></span>
            <span className="sr-only">{t('settings.aiChartsCount', { left: quota.left, daily: quota.daily })}</span>
          </div>
        </div>
        {/* One segment per chart of the day, lit while it is still to make */}
        <div className="flex gap-1 mt-3" aria-hidden="true">
          {Array.from({ length: quota.daily }, (_, i) => <div key={i} className={`h-1.5 flex-1 rounded-full ${i < quota.left ? 'fill-hot' : 'bg-white/10'}`} />)}
        </div>

        {quota.bonus?.active && (
          <div className="mt-5 pt-4 border-t border-white/10 flex items-center gap-3" data-ai-charts-bonus="">
            <ProductHuntLogo size={24} />
            <p className="text-sm text-white/80">{t('settings.aiChartsBonus', { count: quota.bonusDaily, date: date(quota.bonus.until) })}</p>
          </div>
        )}
      </div>
    </Section>
  );
};

// ── Experimental ───────────────────────────────────────────────────────

const CameraIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2" y="6" width="14" height="12" rx="2" /><path d="M16 10l6-3v10l-6-3z" />
  </svg>
);

const TuneIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 17h5v-5h5V7h8" /><path d="M3 21h18" opacity=".45" />
  </svg>
);

const SpeakerIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="2" width="14" height="20" rx="2" /><circle cx="12" cy="14" r="4" /><path d="M12 6h.01" />
  </svg>
);

/**
 * What is still being tried out, each on its own switch; on for admins until
 * they turn it off. Influencer mode: the party's camera button (PartyPage,
 * logic/cameraClip.ts), for share videos with you in them. Autotune: its
 * switch in the volume menu of the parties you host (logic/autotune.ts).
 * Speaker network: tells the speakers from you at the devices you are signed
 * in on, with the singing gate that goes with it (logic/speakerNet.ts).
 */
const EXPERIMENTS = [
  { key: 'influencerMode', id: 'influencer-mode', name: 'settings.influencerMode', hint: 'settings.influencerModeHint', Icon: CameraIcon },
  { key: 'autotune', id: 'autotune', name: 'voices.tune', hint: 'settings.autotuneHint', Icon: TuneIcon },
  { key: 'speakerNet', id: 'speaker-net', name: 'settings.speakerNet', hint: 'settings.speakerNetHint', Icon: SpeakerIcon },
] as const;
const ExperimentalSection = ({ user }: { user: Me }) => {
  const { t } = useTranslation();
  const { setUser } = useAuth();
  const { busy, note, run } = useSaving();
  return (
    <Section id="experimental" title={t('settings.experimental')}>
      <div className={panelBox}>
        <div className="flex items-center justify-between gap-3 mb-3 min-h-5">
          <p className={hint}>{t('settings.experimentalHint')}</p>
          <NoteLine note={note} className="flex-shrink-0" />
        </div>
        {EXPERIMENTS.map(({ key, id, name, hint: about, Icon }, i) => (
          <div key={key} className={`flex items-start justify-between gap-4 pt-3 border-t border-white/[0.07] ${i ? 'mt-3' : ''}`}>
            <div className="min-w-0">
              <div id={id} className={`${settingName} inline-flex items-center gap-2`}><Icon />{t(name)}</div>
              <p id={`${id}-hint`} className={`${hint} mt-0.5`}>{t(about)}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!!user[key]}
              aria-labelledby={id}
              aria-describedby={`${id}-hint`}
              disabled={busy}
              data-experiment={id}
              onClick={() => run(async () => { setUser(await updateAccount({ [key]: !user[key] })); }, t('privacy.saved'))}
              className="switch flex-shrink-0 mt-0.5"
            />
          </div>
        ))}
      </div>
    </Section>
  );
};

// ── Page ───────────────────────────────────────────────────────────────

const SettingsPage = () => {
  const { t } = useTranslation();
  const { user, loading, refresh: refreshMe } = useAuth();
  const [deleted, setDeleted] = useState(false);
  const [avatarNote, setAvatarNote] = useState<Note | null>(null);
  const editor = useAvatarEditor({
    onChange: () => { refreshMe(); },
    onMessage: (text) => setAvatarNote({ text }),
    onError: (text) => setAvatarNote({ text, error: true }),
  });
  const { hash } = useLocation();

  useEffect(() => { document.title = `${t('settings.title')} | SingSpree`; }, [t]);
  // The account menu links to #privacy and #account, our e-mails to #notifications: there once the account is loaded
  useEffect(() => {
    if (!user || !hash) return;
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [user, hash]);

  // Before the check below, which would send them to the sign-in page the moment the account is gone
  if (deleted) return <Navigate to="/" replace state={{ partyNotice: 'account_deleted' }} />;
  if (loading) {
    return <WrapperPage><div className="text-white/40 text-sm text-center py-20 animate-pulse">{t('sections.loading')}</div></WrapperPage>;
  }
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(`/settings${hash}`)}`} replace />;

  return (
    <WrapperPage>
      <PageHeader
        picture={<Avatar username={user.username} src={user.avatar} size={HEADER_PICTURE} />}
        title={t('settings.title')}
        action={<Link to={`/u/${encodeURIComponent(user.username)}`} className={btn.quiet}>{t('settings.viewProfile')}</Link>}
      >
        <div dir="auto" className="own-dir text-sm text-white/60 mt-0.5 truncate">{user.username}</div>
      </PageHeader>

      <PrivacySection />
      <NotificationsSection />
      <BlockedSection />
      <AccountSection user={user} editor={editor} avatarNote={avatarNote} onDeleted={() => setDeleted(true)} />
      <AiChartsSection />
      <ExperimentalSection user={user} />
      {editor.ui}
    </WrapperPage>
  );
};

export default SettingsPage;
