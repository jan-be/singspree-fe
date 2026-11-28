import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { reportAvatar, reportPerson, thrownField, type PersonReportReason } from '../logic/authApi';
import { FlagIcon } from './Icons';

/** What a report from a profile can be about: the picture (where there is one), or the person */
type About = 'picture' | PersonReportReason;

type ReportState = null | 'asking' | 'sending' | 'done' | 'failed' | 'limited' | 'gone';

export interface ReportPersonProps {
  person: { username: string; avatar: string | null };
  /** the flag's own (where it sits in its row) */
  className?: string;
}

/**
 * Reporting someone from their profile: a faint flag (it is rarely needed,
 * and never the first thing to see). A click asks what it is about: their
 * picture, their name, or how they behave; the next sends it to the admins
 * (a picture's as a picture report, backend avatarReports.ts; the others as a
 * report on the person, userReports.ts). Anyone may, guests too. Then it
 * thanks you and stays done.
 */
const ReportPerson = ({ person, className = '' }: ReportPersonProps) => {
  const { t } = useTranslation();
  const [state, setState] = useState<ReportState>(null);
  const [about, setAbout] = useState<About | null>(null);
  useEffect(() => { setState(null); setAbout(null); }, [person.username]);
  const name = person.username;
  const choices: About[] = person.avatar ? ['picture', 'name', 'behaviour'] : ['name', 'behaviour'];

  const send = async () => {
    if (!about) return;
    setState('sending');
    try {
      if (about === 'picture') await reportAvatar(person.avatar ?? '', { place: 'profile' });
      else await reportPerson(name, about);
      setState('done');
    } catch (e) {
      const code = thrownField(e, 'code'); // (a failed call's ApiError, authApi.ts)
      setState(code === 'rate_limited' ? 'limited' : code === 'no_avatar' ? 'gone' : 'failed');
    }
  };

  if (state === 'done' || state === 'gone') {
    return <p className="text-xs text-white/60" role="status" data-person-reported={state}>{state === 'done' ? t('avatar.reported') : t('avatar.reportGone')}</p>;
  }
  if (state === null) {
    return (
      <button
        type="button"
        onClick={() => setState('asking')}
        aria-label={t('personReport.report', { name })}
        title={t('personReport.report', { name })}
        data-report-person=""
        className={`w-6 h-6 -ml-1.5 rounded-full grid place-items-center text-white/30 hover:text-white hover:bg-white/10 transition-colors cursor-pointer ${className}`}
      >
        <FlagIcon size={13} />
      </button>
    );
  }
  const busy = state === 'sending';
  return (
    <div className="text-xs" role="group" aria-label={t('personReport.report', { name })}>
      <p className="text-white/70">{t('personReport.ask', { name })}</p>
      <div className="flex flex-wrap gap-1.5 mt-2" role="radiogroup">
        {choices.map(c => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={about === c}
            disabled={busy}
            onClick={() => setAbout(c)}
            data-report-about={c}
            className={`h-7 px-3 rounded-full ring-1 ring-inset transition-colors cursor-pointer ${about === c ? 'bg-white/[0.16] ring-white/40 text-white' : 'bg-white/[0.05] ring-white/[0.12] text-white/70 hover:text-white hover:bg-white/[0.09]'}`}
          >
            {t(`personReport.${c}`)}
          </button>
        ))}
      </div>
      {state === 'failed' && <p className="mt-2 text-[#ff8a97]" role="alert">{t('avatar.reportFailed')}</p>}
      {state === 'limited' && <p className="mt-2 text-[#ff8a97]" role="alert">{t('avatar.reportLimited')}</p>}
      <div className="flex gap-2 mt-2">
        <button type="button" onClick={send} disabled={busy || !about} className="btn btn-sm btn-stop disabled:opacity-40 disabled:cursor-not-allowed" data-report-send="">{t('avatar.reportSend')}</button>
        <button type="button" onClick={() => { setState(null); setAbout(null); }} disabled={busy} className="btn btn-sm btn-ghost">{t('avatar.cancel')}</button>
      </div>
    </div>
  );
};

export default ReportPerson;
