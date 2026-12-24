import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { thrownField, type BlockedPerson } from '../logic/authApi';
import { useBlocked } from '../logic/blocks';
import Avatar from './Avatar';
import { BlockIcon } from './Icons';

/** Why a block or an unblock did not happen: the key of what to say */
export const blockError = (e: unknown) => (thrownField(e, 'code') === 'limit' ? 'block.limit' : 'block.failed');

/**
 * Whom you blocked (logic/blocks.ts), each with the way back: in the
 * settings, and under a song's comments. Renders nothing while nobody is
 * blocked (`empty` instead, where one is given).
 */
export const BlockedList = ({ empty = null, className = '' }: { empty?: React.ReactNode; className?: string }) => {
  const { t } = useTranslation();
  const { list, unblock } = useBlocked();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const free = async (username: string) => {
    setBusy(username);
    setFailed(false);
    try { await unblock(username); } catch { setFailed(true); } finally { setBusy(null); }
  };

  if (list.length === 0) return <>{empty}</>;
  return (
    <div className={className} data-blocked-list="">
      <ul className="divide-y divide-white/[0.07]">
        {list.map(p => (
          <li key={p.username} className="flex items-center gap-3 py-2">
            <Avatar username={p.username} src={p.avatar} size={28} />
            <span dir="auto" className="own-dir flex-1 min-w-0 truncate text-sm text-white/85">{p.username}</span>
            <button type="button" onClick={() => free(p.username)} disabled={busy === p.username} className="btn btn-sm btn-ghost text-xs" data-unblock={p.username}>
              {t('block.unblock')}
            </button>
          </li>
        ))}
      </ul>
      {failed && <p role="alert" className="mt-2 text-xs text-[#ff8a97]">{t('block.failed')}</p>}
    </div>
  );
};

type Asking = null | 'asking' | 'busy' | 'block.failed' | 'block.limit';

/**
 * Blocking someone from their profile: a faint sign beside the picture's
 * flag (it is rarely needed). A click asks, the next blocks; blocked, it says
 * so and offers the way back. `onBlocked`: the page's own doing when the
 * block is made (a friendship is over with it); `className`: the sign's own
 * (where it sits in its row).
 */
export const BlockPerson = ({ person, onBlocked, className = '' }: { person: BlockedPerson; onBlocked?: () => void; className?: string }) => {
  const { t } = useTranslation();
  const { isBlocked, block, unblock } = useBlocked();
  const [state, setState] = useState<Asking>(null);
  useEffect(() => { setState(null); }, [person.username]);
  const name = person.username;

  const act = async (fn: () => Promise<void>, then?: () => void) => {
    setState('busy');
    try {
      await fn();
      setState(null);
      then?.();
    } catch (e) {
      setState(blockError(e));
    }
  };

  if (isBlocked(name)) {
    return (
      <p className="text-xs text-white/60" role="status" data-blocked-person="">
        {t('block.done', { name })}{' '}
        <button type="button" onClick={() => act(() => unblock(name))} disabled={state === 'busy'} className="underline underline-offset-2 text-white/80 hover:text-white cursor-pointer">
          {t('block.unblock')}
        </button>
        {(state === 'block.failed' || state === 'block.limit') && <span role="alert" className="ms-2 text-[#ff8a97]">{t(state)}</span>}
      </p>
    );
  }
  if (state === null) {
    return (
      <button
        type="button"
        onClick={() => setState('asking')}
        aria-label={t('block.block', { name })}
        title={t('block.block', { name })}
        data-block-person=""
        className={`w-6 h-6 rounded-full grid place-items-center text-white/30 hover:text-white hover:bg-white/10 transition-colors cursor-pointer ${className}`}
      >
        <BlockIcon size={13} />
      </button>
    );
  }
  return (
    <div className="text-xs" role="group" aria-label={t('block.block', { name })}>
      <p className="text-white/70">{t('block.confirm', { name })}</p>
      {(state === 'block.failed' || state === 'block.limit') && <p className="mt-1 text-[#ff8a97]" role="alert">{t(state)}</p>}
      <div className="flex gap-2 mt-2">
        <button type="button" onClick={() => act(() => block(person), onBlocked)} disabled={state === 'busy'} className="btn btn-sm btn-stop" data-block-yes="">{t('block.yes')}</button>
        <button type="button" onClick={() => setState(null)} disabled={state === 'busy'} className="btn btn-sm btn-ghost">{t('avatar.cancel')}</button>
      </div>
    </div>
  );
};
