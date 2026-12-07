import React, { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import WrapperPage from "./WrapperPage";
import { unsubscribeByLink } from "../logic/authApi";
import { useAuth } from "../logic/AuthContext";
import { isNotifyTopic, type NotifyTopic } from "../logic/notifyPrefs";

type State =
  | { step: 'working' }
  | { step: 'off' | 'on'; topic: NotifyTopic }
  | { step: 'failed' };

/**
 * /unsubscribe?t=<token>: where the "Unsubscribe" button of one of our
 * e-mails leads (backend notifyMail.ts). The token names the account and the
 * topic, so nobody has to sign in: opening the page turns that topic's
 * e-mails off (the bell on the site keeps showing it), says so, and offers to
 * turn them back on and the way to all notification settings.
 */
const UnsubscribePage = () => {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const { user, refresh } = useAuth();
  const [state, setState] = useState<State>({ step: 'working' });
  const [busy, setBusy] = useState(false);
  const asked = useRef(false);

  const set = async (on: boolean) => {
    setBusy(true);
    try {
      const { topic, email } = await unsubscribeByLink(token, on);
      if (!isNotifyTopic(topic)) throw new Error('unknown topic');
      setState({ step: email ? 'on' : 'off', topic });
      // (signed in here as that account or not: the settings page reads the account again)
      if (user) refresh?.().catch(() => {});
    } catch {
      setState({ step: 'failed' });
    } finally { setBusy(false); }
  };

  useEffect(() => {
    if (asked.current) return; // once (a development build mounts twice)
    asked.current = true;
    if (token) set(false); else setState({ step: 'failed' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const settings = (
    <Link to="/settings#notifications" className="btn btn-ghost no-underline" data-notification-settings="">{t('unsubscribe.settings')}</Link>
  );

  return (
    <WrapperPage>
      <div className="text-center py-12 sm:py-20 max-w-md mx-auto" data-unsubscribe={state.step}>
        {state.step === 'working' && <p className="text-white/55" role="status">{t('unsubscribe.working')}</p>}
        {state.step === 'failed' && (
          <>
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-white mb-3 text-balance">{t('unsubscribe.failedTitle')}</h1>
            <p className="text-white/55 leading-relaxed mb-8 text-pretty">{t('unsubscribe.failed')}</p>
            {settings}
          </>
        )}
        {(state.step === 'off' || state.step === 'on') && (
          <>
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-white mb-3 text-balance" role="status">
              {t(state.step === 'off' ? 'unsubscribe.offTitle' : 'unsubscribe.onTitle')}
            </h1>
            <p className="text-white/55 leading-relaxed mb-8 text-pretty">
              {t(`unsubscribe.${state.step}.${state.topic}`)}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button type="button" disabled={busy} onClick={() => set(state.step === 'off')} className="btn btn-ghost" data-unsubscribe-undo="">
                {t(state.step === 'off' ? 'unsubscribe.turnOn' : 'unsubscribe.turnOff')}
              </button>
              {settings}
            </div>
          </>
        )}
      </div>
    </WrapperPage>
  );
};

export default UnsubscribePage;
