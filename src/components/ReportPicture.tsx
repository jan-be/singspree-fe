import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { reportAvatar, thrownField } from '../logic/authApi';
import { FlagIcon } from './Icons';

/** Where the picture was seen, sent along with the report */
export interface ReportPictureWhere {
  place: 'profile' | 'party';
  partyId?: string;
  nickname?: string;
}

export interface ReportPictureProps {
  /** the picture as the server gave it */
  path: string;
  where: ReportPictureWhere;
  className?: string;
}

/**
 * How far a report has come: not asked for, asking, on its way, or how it
 * went. `send(report)` sends it; it starts over for another `subject`.
 */
export const useReport = (subject: string) => {
  const [state, setState] = useState<null | 'asking' | 'sending' | 'done' | 'failed' | 'limited' | 'gone'>(null);
  useEffect(() => { setState(null); }, [subject]);
  const send = async (report: () => Promise<unknown>) => {
    setState('sending');
    try {
      await report();
      setState('done');
    } catch (e) {
      const code = thrownField(e, 'code'); // (a failed call's ApiError, authApi.ts)
      setState(code === 'rate_limited' ? 'limited' : code === 'no_avatar' ? 'gone' : 'failed');
    }
  };
  return { state, setState, send };
};

/**
 * "Report picture": tells the admins that someone's profile picture should
 * not be there (backend avatarReports.ts). Anyone may, guests too. A faint
 * flag where the picture is shown (it is rarely needed, and never the first
 * thing to see): a click on it asks, the next sends; then it thanks you and
 * stays done. `path` is
 * the picture as the server gave it; `where` { place, partyId?, nickname? }
 * goes along so the admins know where it was seen.
 */
const ReportPicture = ({ path, where, className = '' }: ReportPictureProps) => {
  const { t } = useTranslation();
  const { state, setState, send } = useReport(path);

  if (state === 'done' || state === 'gone') {
    return <p className={`text-xs text-white/60 ${className}`} role="status">{state === 'done' ? t('avatar.reported') : t('avatar.reportGone')}</p>;
  }
  if (state === null) {
    return (
      <button
        type="button"
        onClick={() => setState('asking')}
        aria-label={t('avatar.report')}
        title={t('avatar.report')}
        data-report-picture=""
        className={`w-6 h-6 -ml-1.5 rounded-full grid place-items-center text-white/30 hover:text-white hover:bg-white/10 transition-colors cursor-pointer ${className}`}
      >
        <FlagIcon size={13} />
      </button>
    );
  }
  return (
    <div className={`text-xs ${className}`} role="group" aria-label={t('avatar.report')}>
      <p className="text-white/70">{t('avatar.reportConfirm')}</p>
      {state === 'failed' && <p className="mt-1 text-[#ff8a97]" role="alert">{t('avatar.reportFailed')}</p>}
      {state === 'limited' && <p className="mt-1 text-[#ff8a97]" role="alert">{t('avatar.reportLimited')}</p>}
      <div className="flex gap-2 mt-2">
        <button type="button" onClick={() => send(() => reportAvatar(path, where))} disabled={state === 'sending'} className="btn btn-sm btn-stop">{t('avatar.reportSend')}</button>
        <button type="button" onClick={() => setState(null)} disabled={state === 'sending'} className="btn btn-sm btn-ghost">{t('avatar.cancel')}</button>
      </div>
    </div>
  );
};

export default ReportPicture;
