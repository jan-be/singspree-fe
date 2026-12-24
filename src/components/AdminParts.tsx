import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n/i18n';
import { timeAgo } from '../logic/timeAgo';
import { localizedHostNames, hostLabel } from '../logic/hostNames';
import { appendPage, type LoadedRows } from '../logic/adminPlays';

/**
 * The admin console's building blocks (tiles, sections, badges, thumbnails,
 * buttons), shared by AdminPage.tsx and its tabs (AdminOverviewTab.tsx,
 * AdminInbox.tsx, AdminChartJobs.tsx, …), so all of /admin looks alike.
 */

/**
 * What a tab gets from the page for its buttons: `run` does an action with
 * every button disabled meanwhile (`busy`) and its error shown at the top of
 * the page, `say` puts what it did there, `fail` an error from loading.
 */
export interface AdminActions {
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  say: (msg: string) => void;
  fail: (e: unknown) => void;
}

export const useAgo = () => {
  const { i18n: inst } = useTranslation();
  return (d: string | number) => timeAgo(d, { lang: inst.language });
};

const HOST_NAMES = localizedHostNames(i18n.options?.resources ?? i18n.store?.data); // "Gastgeber", "ホスト", …

/** A player's name, with "(host)" after a default host name in another language. */
export const useName = () => {
  const { t } = useTranslation();
  return (name: string) => hostLabel(name, HOST_NAMES, t('admin.host'));
};

export const btn = {
  primary: 'btn btn-sm btn-primary',
  quiet: 'btn btn-sm btn-ghost',
  danger: 'btn btn-sm btn-stop',
};

/** A panel on the stage: the cards, lists and tiles of /admin */
export const panel = 'rounded-2xl bg-panel border border-white/10';

/** A list in one panel, rows parted by hairlines */
export const list = `${panel} divide-y divide-white/[0.07] overflow-hidden`;

/** A small panel of its own inside a section, with an uppercase label */
export const card = `${panel} p-4 min-w-0`;
export const cardLabel = 'pop-label mb-3';

/** Loading line, as the front page's */
export const Loading = () => <div className="text-white/40 text-sm text-center py-6 animate-pulse">{useTranslation().t('sections.loading')}</div>;

/** A soft note under a heading: green when something worked, red when it did not */
export const Notice = ({ tone = 'ok', className = '', children }: { tone?: 'ok' | 'error'; className?: string; children?: React.ReactNode }) => (
  <div
    role={tone === 'ok' ? 'status' : 'alert'}
    className={`rounded-xl border px-3.5 py-2 text-sm ${tone === 'ok' ? 'bg-emerald-400/10 border-emerald-400/20 text-emerald-200' : 'bg-red-500/10 border-red-400/25 text-red-200'} ${className}`}
  >
    {children}
  </div>
);

/**
 * A number with its name. `accent` (a text colour class) lights the small dot
 * before the name; `warn` turns the number itself red (a limit reached).
 */
export const StatTile = ({ label, value, accent, small, warn }: { label: string; value: React.ReactNode; accent?: string; small?: boolean; warn?: boolean }) => (
  <div className={`${panel} px-4 py-3 min-w-0`}>
    <div className="flex items-center gap-1.5 text-xs text-white/55 min-w-0">
      {accent && <span className={`w-1.5 h-1.5 rounded-full bg-current flex-shrink-0 ${accent}`} aria-hidden="true" />}
      <span className="truncate" title={label}>{label}</span>
    </div>
    <div className={`${small ? 'text-lg mt-1.5' : 'text-2xl mt-1'} font-semibold tabular-nums tracking-[-0.02em] leading-tight ${warn ? 'text-red-300' : 'text-white'}`}>{value}</div>
  </div>
);

export const Section = ({ title, children, aside }: { title: React.ReactNode; children?: React.ReactNode; aside?: React.ReactNode }) => (
  <section className="mt-12">
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-3">
      <h2 className="text-xl font-semibold tracking-[-0.015em] text-white">{title}</h2>
      {aside}
    </div>
    {children}
  </section>
);

/** A section's explanation under its heading */
export const Hint = ({ className = 'mb-4', children }: { className?: string; children?: React.ReactNode }) => (
  <p className={`text-[13px] leading-relaxed text-white/50 max-w-3xl ${className}`}>{children}</p>
);

const TONES = {
  gray: 'bg-white/10 text-white/65',
  cyan: 'bg-cyan-400/15 text-cyan-200',
  green: 'bg-emerald-400/15 text-emerald-300',
  magenta: 'bg-hot/15 text-pink-300',
  yellow: 'bg-amber-400/15 text-amber-300',
  red: 'bg-red-500/15 text-red-300',
};
/** A badge's colour */
export type BadgeTone = keyof typeof TONES;
export const Badge = ({ tone = 'gray', children }: { tone?: BadgeTone; children?: React.ReactNode }) => (
  <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider leading-tight whitespace-nowrap ${TONES[tone] ?? TONES.gray}`}>{children}</span>
);

export const Thumb = ({ videoId }: { videoId: string | null }) => (videoId
  ? <img src={`https://i.ytimg.com/vi/${videoId}/default.jpg`} alt="" className="w-14 h-10 rounded-lg object-cover flex-shrink-0 bg-white/[0.06] ring-1 ring-inset ring-white/10" loading="lazy" />
  : <div className="w-14 h-10 rounded-lg bg-white/[0.06] flex-shrink-0" />);

/** Filter chips in a row (a section's status filter), each with its count when known */
export const FilterButtons = <T extends string | number>({ options, value, onChange, label, counts }: {
  options: T[];
  value: T;
  onChange: (option: T) => void;
  label: (option: T) => string;
  counts?: Partial<Record<T, number>> | null;
}) => (
  <div className="flex flex-wrap gap-1.5">
    {options.map(o => (
      <button
        key={o}
        type="button"
        aria-pressed={value === o}
        onClick={() => onChange(o)}
        className="chip h-8 px-3 text-[13px]"
      >
        {label(o)}{counts ? ` (${counts[o] ?? 0})` : ''}
      </button>
    ))}
  </div>
);

/**
 * A list read page by page: the loading line until the first is here, a line
 * when there is nothing (`empty`), and "Show more" while there is more.
 * `children` draws a row, with its key.
 */
export const PagedList = <T, P extends LoadedRows<T>>({ page, empty, busy, onMore, children }: {
  page: (P & LoadedRows<T>) | null; empty: string; busy: boolean; onMore: (loaded: P) => void; children: (row: T) => React.ReactNode;
}) => {
  const { t } = useTranslation();
  if (!page) return <Loading />;
  return (
    <>
      <ul className={list}>
        {page.rows.length === 0 && <li className="px-4 py-3 text-sm text-white/45">{empty}</li>}
        {page.rows.map(children)}
      </ul>
      {page.hasMore && <button type="button" disabled={busy} onClick={() => onMore(page)} className={`${btn.quiet} mt-3`}>{t('admin.showMore')}</button>}
    </>
  );
};

/** A page of a list with a status filter, as the API answers it (without `hasMore`: all of it) */
type StatusPage<R, S extends string> = { data: R[]; hasMore?: boolean; counts: Record<S, number> };
const PAGE = 20;

/**
 * A list with a status filter (the inbox's reports and app addresses), at
 * first with what waits (`waiting`). `count`: the overview's number of those,
 * read every few seconds; when it differs from the list's, the list is read
 * again, so new ones show up by themselves. `fetch` must stay the same function.
 */
export function useStatusList<R extends { id: string | number }, S extends string>(
  fetch: (status: S, offset: number, limit: number) => Promise<StatusPage<R, S>>, waiting: S, count: number | undefined, { run, fail }: AdminActions,
) {
  const [status, setStatus] = useState(waiting);
  const [page, setPage] = useState<(LoadedRows<R> & { counts: Record<S, number> }) | null>(null);
  const statusNow = useRef(status);
  statusNow.current = status;

  const reload = useCallback(() => fetch(status, 0, PAGE).then(p => {
    if (statusNow.current === status) setPage({ rows: p.data, hasMore: p.hasMore ?? false, counts: p.counts }); // (else another was picked meanwhile)
  }).catch(fail), [fetch, status, fail]);
  useEffect(() => { setPage(null); reload(); }, [reload]);
  useEffect(() => {
    if (count != null && page && page.counts[waiting] !== count) reload();
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps

  const more = (loaded: LoadedRows<R>) => run(async () => {
    const p = await fetch(status, loaded.rows.length, PAGE);
    setPage(s => (s === loaded ? { ...appendPage(loaded, { data: p.data, hasMore: p.hasMore ?? false }), counts: p.counts } : s));
  });
  return { status, setStatus, page, reload, more };
}

/** The section of a useStatusList; `texts` has its title and hint, `label` names a status */
export const StatusSection = <R extends { id: string | number }, S extends string>({ texts, label, statuses, of, busy, children }: {
  texts: string; label: (status: S) => string; statuses: S[]; of: ReturnType<typeof useStatusList<R, S>>; busy: boolean; children: (row: R) => React.ReactNode;
}) => {
  const { t } = useTranslation();
  return (
    <Section
      title={t(`${texts}.title`)}
      aside={<FilterButtons options={statuses} value={of.status} onChange={of.setStatus} label={label} counts={of.page?.counts} />}
    >
      <Hint>{t(`${texts}.hint`)}</Hint>
      <PagedList page={of.page} empty={t('admin.reports.none')} busy={busy} onMore={of.more}>{children}</PagedList>
    </Section>
  );
};

/** A row of a BarList: `n` sizes its bar, `text` stands at its end; `hot` a magenta bar, `inferred` in italics, `hint` on hover */
export interface BarRow { key: string; label: string; n: number; text: React.ReactNode; hot?: boolean; hint?: string; inferred?: boolean }

/** Rows with a bar each, the bar being the share of the longest */
export const BarList = ({ rows, empty }: { rows: BarRow[]; empty: string }) => {
  if (rows.length === 0) return <p className="text-sm text-white/45">{empty}</p>;
  const max = Math.max(1, ...rows.map(r => r.n));
  return (
    <ul className="space-y-1">
      {rows.map(r => (
        <li key={r.key} className="relative rounded-lg overflow-hidden px-2.5 py-1.5">
          <div className={`absolute inset-y-0 left-0 rounded-lg ${r.hot ? 'bg-hot/20' : 'bg-violet-300/[0.13]'}`} style={{ width: `${(r.n / max) * 100}%` }} aria-hidden="true" />
          <div className="relative flex items-center justify-between gap-3 text-sm" title={r.hint}>
            <span className={`truncate min-w-0 ${r.inferred ? 'text-white/55 italic' : 'text-white/90'}`}>{r.label}</span>
            <span className="text-xs text-white/70 flex-shrink-0 tabular-nums whitespace-nowrap">{r.text}</span>
          </div>
        </li>
      ))}
    </ul>
  );
};

/** For a chart's tooltip: centred on `x`, kept inside the chart's `width` */
export const useTooltipPlace = (x: number, width: number) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tip = ref.current;
    if (!tip) return;
    const w = tip.offsetWidth;
    tip.style.left = `${Math.min(Math.max(x - w / 2, 0), Math.max(0, width - w))}px`;
  });
  return ref;
};

/** A chart's line through some points, as an SVG path */
export const linePath = (run: [number, number][]) => run.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');

/** A two-letter country code's flag; Cloudflare's XX (unknown) and T1 (Tor) have none, so they stay as they are. */
export const countryFlag = (code: string) => (!/^[A-Z]{2}$/.test(code) || code === 'XX' || code === 'T1'
  ? code
  : String.fromCodePoint(...[...code].map(c => 127397 + c.charCodeAt(0))));

/** Flag and name for a two-letter country code (countryFlag's two exceptions: the code alone). */
export const countryLabel = (code: string, lang: string) => {
  const flag = countryFlag(code);
  if (flag === code) return code;
  let name = code;
  try { name = new Intl.DisplayNames([lang], { type: 'region' }).of(code) ?? code; } catch { /* not a region the browser knows */ }
  return `${flag} ${name}`;
};
