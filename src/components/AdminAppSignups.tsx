import { useTranslation } from 'react-i18next';
import { StatusSection, btn, useAgo, useStatusList, type AdminActions } from './AdminParts';
import { adminAppSignupAdded, adminRemoveAppSignup, getAdminAppSignups, type AdminAppSignup, type AppPlatform, type AppSignupStatus } from '../logic/authApi';

const STATUSES: Record<AppPlatform, AppSignupStatus[]> = { android: ['waiting', 'added'], ios: ['waiting'] };
const FETCH = {
  android: (status: AppSignupStatus) => getAdminAppSignups('android', status),
  ios: (status: AppSignupStatus) => getAdminAppSignups('ios', status),
};

/**
 * /admin's list of the addresses left for an app (backend appSignups.ts).
 *
 * android: a closed test's addresses go into Play Console by hand. Copy
 * addresses, paste them there, then Added on each, which mails them the link
 * they opt in through.
 * ios: they wait for the day there is an app; nothing is sent from here.
 *
 * `count`: the overview's count of those waiting (useStatusList).
 */
const AdminAppSignups = ({ platform, count, actions }: { platform: AppPlatform; count: number | undefined; actions: AdminActions }) => {
  const { t } = useTranslation();
  const ago = useAgo();
  const { busy, run, say, fail } = actions;
  const texts = platform === 'android' ? 'admin.testers' : 'admin.ios';
  const signups = useStatusList<AdminAppSignup, AppSignupStatus>(FETCH[platform], 'waiting', count, actions);
  const rows = signups.page?.rows ?? [];

  const copy = () => navigator.clipboard.writeText(rows.map(r => r.email).join(', '))
    .then(() => say(t('admin.testers.copied', { count: rows.length })), fail);
  const added = (r: AdminAppSignup) => run(async () => {
    const { mailed } = await adminAppSignupAdded(r.id);
    say(t(mailed ? 'admin.testers.mailed' : 'admin.testers.notMailed', { email: r.email }));
    await signups.reload();
  });
  const remove = (r: AdminAppSignup) => {
    if (!window.confirm(t('admin.testers.removeConfirm', { email: r.email }))) return;
    run(async () => {
      await adminRemoveAppSignup(r.id);
      say(t('admin.testers.removed', { email: r.email }));
      await signups.reload();
    });
  };

  return (
    <>
      <StatusSection texts={texts} label={s => t(`${texts}.status.${s}`)} statuses={STATUSES[platform]} of={signups} busy={busy}>
        {r => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-testid={`${platform}-signup`}>
            <div className="min-w-0">
              <div className="text-sm font-medium text-white break-all select-all">{r.email}</div>
              <div className="text-xs text-white/45">
                {r.addedAt ? t('admin.testers.wasAdded', { time: ago(r.addedAt) }) : ago(r.createdAt)}{r.lang ? ` · ${r.lang}` : ''}
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {platform === 'android' && !r.addedAt && <button type="button" disabled={busy} onClick={() => added(r)} className={btn.primary}>{t('admin.testers.added')}</button>}
              <button type="button" disabled={busy} onClick={() => remove(r)} className={btn.quiet}>{t('admin.testers.remove')}</button>
            </div>
          </li>
        )}
      </StatusSection>
      {signups.status === 'waiting' && rows.length > 0 && (
        <button type="button" onClick={copy} className={`${btn.quiet} mt-3`}>{t('admin.testers.copy')}</button>
      )}
    </>
  );
};

export default AdminAppSignups;
