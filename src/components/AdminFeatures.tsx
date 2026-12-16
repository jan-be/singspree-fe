import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { getAdminSettingsUse } from '../logic/authApi';
import type { AdminSettingUse, AdminSettingsUse, SettingValue } from '../logic/authApi';
import { trialShares } from '../logic/highwayView';
import { Badge, FilterButtons, Hint, Loading, Section, card, cardLabel, countryFlag, panel, useAgo, useName } from './AdminParts';

/**
 * /admin's Features tab: which settings of the party page people use
 * (backend settingsUse.ts, GET /admin/settings-use). A row per setting: who
 * had it off its usual value, in how many parties, who changed it and how
 * often, and what songs began with. A row looked at closer shows its values,
 * the changes from one to another, the people and the latest changes.
 */
const DAYS = [7, 28, 365];

/** A setting's value as the page writes it */
export function settingValueLabel(t: TFunction, setting: Pick<AdminSettingUse, 'name' | 'kind'>, value: SettingValue | null): string {
  if (value === null) return '–';
  if (setting.kind === 'switch') return t(value ? 'admin.features.on' : 'admin.features.off');
  switch (setting.name) {
    case 'highway': return t(`bottom.highwayViews.${value}`, { defaultValue: String(value) });
    case 'difficulty': return t(`difficulty.${value}`, { defaultValue: String(value) });
    case 'speed': return `${value}×`;
    case 'key': return Number(value) > 0 ? `+${value}` : String(value).replace('-', '−');
    case 'vocals': case 'music': return `${value} %`;
    case 'lyricRows': return value === 0 ? t('admin.features.usualRows') : t('admin.features.rows', { count: Number(value) });
    default: return String(value);
  }
}

/** Rows with a bar each, the bar being the share of the longest */
const Bars = ({ rows, empty }: { rows: { key: string; label: string; n: number; text: React.ReactNode; usual?: boolean }[]; empty: string }) => {
  if (rows.length === 0) return <p className="text-sm text-white/45">{empty}</p>;
  const max = Math.max(1, ...rows.map(r => r.n));
  return (
    <ul className="space-y-1">
      {rows.map(r => (
        <li key={r.key} className="relative rounded-lg overflow-hidden px-2.5 py-1.5">
          <div className={`absolute inset-y-0 left-0 rounded-lg ${r.usual ? 'bg-violet-300/[0.13]' : 'bg-hot/20'}`} style={{ width: `${(r.n / max) * 100}%` }} aria-hidden="true" />
          <div className="relative flex items-center justify-between gap-3 text-sm">
            <span className="truncate min-w-0 text-white/90">{r.label}</span>
            <span className="text-xs text-white/70 flex-shrink-0 tabular-nums whitespace-nowrap">{r.text}</span>
          </div>
        </li>
      ))}
    </ul>
  );
};

const AdminFeatures = ({ onError = () => {} }: { onError?: (e: unknown) => void }) => {
  const { t, i18n } = useTranslation();
  const ago = useAgo();
  const hostName = useName();
  const [days, setDays] = useState(28);
  const [name, setName] = useState('highway');
  const [data, setData] = useState<AdminSettingsUse | null>(null);
  // (the table stays while another setting's details are read: only other days start anew)
  useEffect(() => { setData(null); }, [days]);
  useEffect(() => {
    let active = true;
    getAdminSettingsUse(days, name).then(d => { if (active) setData(d); }).catch(e => { if (active) onError(e); });
    return () => { active = false; };
  }, [days, name]); // eslint-disable-line react-hooks/exhaustive-deps

  const fmt = (n: number) => Number(n).toLocaleString(i18n.language);
  const settingName = (s: Pick<AdminSettingUse, 'name'>) => t(`admin.features.names.${s.name}`, { defaultValue: s.name });
  const label = (s: Pick<AdminSettingUse, 'name' | 'kind'>, v: SettingValue | null) => settingValueLabel(t, s, v);
  const cell = 'px-3 py-2 text-right tabular-nums whitespace-nowrap';
  const picked = data?.settings.find(s => s.name === name) ?? null;
  const detail = data?.detail?.name === name ? data.detail : null;

  /** What songs began with, in a line: a choice's or a switch's values all, a slider's most used */
  const began = (s: AdminSettingUse) => {
    const shown = s.kind === 'number' ? [...s.values].sort((a, b) => b.people - a.people).slice(0, 4) : s.values;
    if (shown.length === 0) return <span className="text-white/35">–</span>;
    return shown.map((v, i) => (
      <React.Fragment key={String(v.value)}>
        {i > 0 && <span className="text-white/25"> · </span>}
        <span className={v.value === s.normal ? 'text-white/55' : 'text-white'}>{label(s, v.value)} <span className="tabular-nums">{fmt(v.people)}</span></span>
      </React.Fragment>
    ));
  };

  return (
    <Section
      title={t('admin.features.title')}
      aside={<FilterButtons options={DAYS} value={days} onChange={setDays} label={d => t('admin.origins.days', { count: d })} />}
    >
      <Hint>{t('admin.features.hint')}</Hint>
      {!data ? <Loading>{t('sections.loading')}</Loading> : (
        <div className="grid grid-cols-1 gap-3" data-admin-features="">
          <p className="text-sm text-white/65" data-features-total="">
            {data.since ? (
              <>
                {t('admin.features.since', { date: new Date(data.since).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) })}{' '}
                <span className="text-white tabular-nums">
                  {fmt(data.plays)} {t('admin.features.begun', { count: data.plays })} · {fmt(data.people)} {t('admin.features.people', { count: data.people })} · {fmt(data.parties)} {t('admin.features.partiesWord', { count: data.parties })}
                </span>
              </>
            ) : t('admin.features.nothingYet')}
          </p>

          <div className={`${panel} overflow-x-auto`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-white/50 border-b border-white/[0.07]">
                  <th className="px-3 py-2 text-left font-medium">{t('admin.features.columns.setting')}</th>
                  {(['used', 'parties', 'changedBy', 'changes'] as const).map(c => (
                    <th key={c} className="px-3 py-2 text-right font-medium whitespace-nowrap" title={t(`admin.features.hints.${c}`)}>{t(`admin.features.columns.${c}`)}</th>
                  ))}
                  <th className="px-3 py-2 text-left font-medium whitespace-nowrap" title={t('admin.features.hints.began')}>{t('admin.features.columns.began')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {data.settings.map(s => {
                  const on = s.name === name;
                  const quiet = !s.used.people && !s.changed.times;
                  return (
                    <tr
                      key={s.name}
                      data-setting={s.name}
                      onClick={() => setName(s.name)}
                      className={`cursor-pointer ${on ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]'} ${quiet ? 'text-white/45' : 'text-white'}`}
                    >
                      <td className="px-3 py-2 whitespace-nowrap">
                        <button type="button" aria-pressed={on} onClick={() => setName(s.name)} className={`text-left hover:underline ${on ? 'font-semibold text-white' : ''}`}>
                          {settingName(s)}
                        </button>
                        <span className="ml-2 text-xs text-white/35">{t('admin.features.usual', { value: label(s, s.normal) })}</span>
                      </td>
                      <td className={cell}>
                        {fmt(s.used.people)}
                        {s.people > 0 && <span className="text-white/40"> {t('admin.features.of', { count: s.people, n: fmt(s.people) })}</span>}
                      </td>
                      <td className={cell}>{fmt(s.used.parties)}</td>
                      <td className={cell}>{fmt(s.changed.people)}</td>
                      <td className={cell}>{fmt(s.changed.times)}</td>
                      <td className="px-3 py-2 text-xs whitespace-nowrap">{began(s)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {picked && (
            <div className="mt-6" data-feature-detail={picked.name}>
              <h3 className="text-base font-semibold text-white mb-3">{settingName(picked)}</h3>
              {/* (logic/highwayView.ts: some browsers are given a view by chance, and count here like a pick) */}
              {picked.name === 'highway' && trialShares().length > 0 && (
                <p className="-mt-1.5 mb-3 max-w-3xl text-xs text-white/50" data-feature-trial="">
                  {t('admin.features.highwayTrial', { shares: trialShares().map(([view, share]) => `${label(picked, view)} ${share} %`).join(', ') })}
                </p>
              )}
              <div className={`grid grid-cols-1 lg:grid-cols-2 gap-3 ${detail ? '' : 'opacity-60'}`}>
                <div className={card}>
                  <div className={cardLabel}>{t('admin.features.began')}</div>
                  <Bars
                    empty={t('admin.features.beganNone')}
                    rows={picked.values.map(v => ({
                      key: String(v.value), label: label(picked, v.value), n: v.people, usual: v.value === picked.normal,
                      text: <>{fmt(v.people)} <span className="text-white/40">{t('admin.features.people', { count: v.people })}</span> · {fmt(v.plays)} <span className="text-white/40">{t('admin.features.songs', { count: v.plays })}</span></>,
                    }))}
                  />
                </div>

                <div className={card}>
                  <div className={cardLabel}>{t('admin.features.moves')}</div>
                  <Bars
                    empty={t('admin.features.movesNone')}
                    rows={picked.moves.slice(0, 12).map(m => ({
                      key: `${m.from} ${m.to}`, label: `${label(picked, m.from)} → ${label(picked, m.to)}`, n: m.times, usual: m.to === picked.normal,
                      text: <>{fmt(m.times)}× · {fmt(m.people)} <span className="text-white/40">{t('admin.features.people', { count: m.people })}</span></>,
                    }))}
                  />
                </div>

                <div className={card}>
                  <div className={cardLabel} title={t('admin.features.whoHint')}>{t('admin.features.who')}</div>
                  {!detail ? <Loading>{t('sections.loading')}</Loading> : detail.people.length === 0 ? <p className="text-sm text-white/45">{t('admin.features.whoNone')}</p> : (
                    <ol className="divide-y divide-white/[0.07]" data-feature-people="">
                      {detail.people.map((p, i) => (
                        <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-sm">
                          <span className="min-w-0 flex-1 truncate text-white">
                            {p.username
                              ? <Link to={`/u/${encodeURIComponent(p.username)}`} className="hover:underline">{p.username}</Link>
                              : <>{p.nickname ? hostName(p.nickname) : '–'} <span className="text-white/40">· {t('admin.shares.guest')}</span></>}
                          </span>
                          {/* how it stands with them now: back at the usual value in grey */}
                          <Badge tone={p.value === picked.normal ? 'gray' : 'magenta'}>{label(picked, p.value)}</Badge>
                          <span className="text-xs text-white/55 tabular-nums whitespace-nowrap">
                            {fmt(p.plays)} {t('admin.features.songs', { count: p.plays })} · {fmt(p.changes)} {t('admin.features.changesWord', { count: p.changes })} · {ago(p.lastAt)}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>

                <div className={card}>
                  <div className={cardLabel}>{t('admin.features.recent')}</div>
                  {!detail ? <Loading>{t('sections.loading')}</Loading> : detail.recent.length === 0 ? <p className="text-sm text-white/45">{t('admin.features.movesNone')}</p> : (
                    <ol className="divide-y divide-white/[0.07]" data-feature-changes="">
                      {detail.recent.map(c => (
                        <li key={c.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-sm">
                          <span className="min-w-0 flex-1 truncate text-white">
                            {c.country && <span className="mr-1.5" title={c.country}>{countryFlag(c.country)}</span>}
                            {c.username
                              ? <Link to={`/u/${encodeURIComponent(c.username)}`} className="hover:underline">{c.username}</Link>
                              : c.nickname ? hostName(c.nickname) : '–'}
                            {c.partyId && <span className="text-white/40"> · {c.partyId}</span>}
                            {c.host && <span className="text-white/40"> · {t('admin.features.hostPage')}</span>}
                          </span>
                          <span className="text-white/85 whitespace-nowrap">{label(picked, c.from)} → {label(picked, c.value)}</span>
                          <span className="text-xs text-white/55 tabular-nums whitespace-nowrap">{ago(c.at)}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </Section>
  );
};

export default AdminFeatures;
