import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../logic/AuthContext';
import { confirmWithPasskey, isCancelled, passkeysSupported, startConfirmCode, verifyConfirmCode } from '../logic/authApi';
import { errorMessage } from './SignInDialog';

/**
 * An admin shows that it is them (logic/confirmAdmin.ts): with a passkey, or with a code mailed to the account's
 * address. On /admin in place of the console, anywhere else in a dialog (ConfirmDialog). `titleId`: for the dialog's name.
 */
const ConfirmIdentity = ({ onDone, onCancel, titleId }: { onDone: () => unknown; onCancel?: () => void; titleId?: string }) => {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [sent, setSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const passkey = passkeysSupported() && Boolean(user?.passkeys.length);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setNote(null);
    try { await fn(); } catch (e) { if (!isCancelled(e)) setNote({ text: errorMessage(t, e), error: true }); } finally { setBusy(false); }
  };
  const byPasskey = () => run(async () => { await confirmWithPasskey(); await onDone(); });
  const sendCode = () => run(async () => {
    const { devCode: shown } = await startConfirmCode(i18n.language);
    setDevCode(shown ?? null);
    if (sent) setNote({ text: t('auth.codeResent') });
    setSent(true);
  });
  const byCode = (e: React.FormEvent) => { e.preventDefault(); run(async () => { await verifyConfirmCode(code.trim()); await onDone(); }); };

  return (
    <div>
      <h2 id={titleId} className="text-lg font-semibold tracking-[-0.01em] text-white">{t('admin.confirm.title')}</h2>
      <p className="mt-1 text-sm text-white/60">{t('admin.confirm.text')}</p>
      {sent ? (
        <form className="mt-4 space-y-3" onSubmit={byCode}>
          <label className="block text-sm text-white/70" htmlFor="confirm-code">{t('auth.codeSentTo', { email: user?.email })}</label>
          {devCode && <p className="text-xs text-amber-200/90">{t('auth.devCode', { code: devCode })}</p>}
          <input
            id="confirm-code" autoFocus value={code} onChange={e => setCode(e.target.value)} aria-label={t('auth.code')}
            inputMode="numeric" autoComplete="one-time-code" maxLength={6} dir="ltr"
            className="field h-14 ps-[calc(1rem+0.4em)] pe-4 text-center font-mono text-2xl font-semibold tracking-[0.4em]"
          />
          <button type="submit" disabled={busy || code.trim().length !== 6} className="btn btn-primary w-full">{t('admin.confirm.confirm')}</button>
          <button type="button" disabled={busy} onClick={sendCode} className="btn btn-ghost w-full">{t('auth.sendAgain')}</button>
        </form>
      ) : (
        <div className="mt-4 space-y-2">
          {passkey && <button type="button" disabled={busy} onClick={byPasskey} className="btn btn-primary w-full">{t('admin.confirm.passkey')}</button>}
          <button type="button" disabled={busy} onClick={sendCode} className={`btn ${passkey ? 'btn-ghost' : 'btn-primary'} w-full`}>{t(passkey ? 'auth.sendCodeInstead' : 'admin.confirm.sendCode')}</button>
        </div>
      )}
      {note && <p role={note.error ? 'alert' : 'status'} className={`mt-3 text-sm ${note.error ? 'text-[#ff8a97]' : 'text-emerald-200'}`}>{note.text}</p>}
      {onCancel && <button type="button" onClick={onCancel} className="btn btn-ghost w-full mt-2">{t('auth.notNow')}</button>}
    </div>
  );
};

export default ConfirmIdentity;
