import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import i18n from 'i18next';
import { getMe, getMyBest, logout as apiLogout, updateAccount, type BestScores, type Me } from './authApi';
import { flushPlaylists, setPlaylistsAccount } from './playlists';
import { loadSaveRecordings, storeSaveRecordings } from './takes';
import { loadVoice, storeVoice } from './voices';

/** What useAuth gives */
export interface AuthContextValue {
  /** the signed-in user, or null */
  user: Me | null;
  /** true until /auth/me first answered */
  loading: boolean;
  /** the signed-in user's best per song (empty when signed out) */
  best: BestScores;
  refresh: () => Promise<void>;
  refreshBest: () => Promise<void>;
  /** signed in or out (null) here: the new user, and their best scores */
  setUser: (me: Me | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({ user: null, loading: true, best: {}, refresh: async () => {}, refreshBest: async () => {}, setUser: () => {}, logout: async () => {} });

/**
 * Who is signed in (session cookie) plus their best score per song, used for
 * the star badges on song cards. Re-checked when the tab regains focus, so
 * signing in from another tab is picked up without a reload.
 */
export const AuthProvider = ({ children }: { children?: React.ReactNode }) => {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [best, setBest] = useState<BestScores>({});
  const userIdRef = useRef<number | null>(null);

  const refreshBest = useCallback(async () => {
    const id = userIdRef.current;
    try {
      const mine = await getMyBest();
      if (userIdRef.current === id) setBest(mine); // (else signed out or in as someone else meanwhile)
    } catch { /* keep what we have */ }
  }, []);

  const askingRef = useRef(0); // /auth/me requests under way
  const changesRef = useRef(0); // the account changed here (signedIn)
  const refresh = useCallback(async () => {
    askingRef.current++;
    const changes = changesRef.current;
    try {
      const me = await getMe();
      // Changed here since it was asked: the answer tells of the time before.
      // A passkey prompt closing focuses the tab just as its sign-in comes back,
      // so this left without the new cookie and, landing after the sign-in,
      // brought "Sign in" back until the next reload.
      if (changes !== changesRef.current) return;
      setUser(me);
      if (me?.id !== userIdRef.current) {
        userIdRef.current = me?.id ?? null;
        if (me) await refreshBest(); else setBest({});
      }
    } catch { /* offline: keep the last known state */ }
    finally { askingRef.current--; setLoading(false); }
  }, [refreshBest]);

  useEffect(() => { refresh(); }, [refresh]);
  // Not while one is under way: a first visit's browser id comes with the
  // answer (backend contentGate.ts), and the focus a new page gets as it
  // loads sent more requests without one, each handed an id of its own.
  // The party was made under one and the chart asked for with another
  // (two refusals on 2026-10-21/22, both visitors moving over from singpro.app).
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === 'visible' && !askingRef.current) refresh(); };
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
    return () => { document.removeEventListener('visibilitychange', onFocus); window.removeEventListener('focus', onFocus); };
  }, [refresh]);

  const signedIn = useCallback((me: Me | null) => {
    changesRef.current++;
    setUser(me);
    userIdRef.current = me?.id ?? null;
    if (me) refreshBest(); else setBest({});
  }, [refreshBest]);

  // The language the account uses the site in, for the e-mails we write it (backend users.lang): told once it
  // differs from what the account has, and again when the language is changed here. Only to a backend that
  // sends the field at all.
  const langTold = useRef('');
  useEffect(() => {
    const tell = () => {
      const lang = i18n.language;
      if (!user || user.lang === undefined || !lang || user.lang === lang) return;
      const key = `${user.id}:${lang}`;
      if (langTold.current === key) return;
      langTold.current = key;
      updateAccount({ lang }).catch(() => { /* a language the backend has no e-mails in, or offline: stays as it is */ });
    };
    tell();
    i18n.on('languageChanged', tell);
    return () => { i18n.off('languageChanged', tell); };
  }, [user]);

  // "Save recordings" is the account's (logic/takes.ts). It was each browser's own switch until Dec 2026: one that
  // is off here goes to an account that never chose. What the account has is kept here too, for the page's first
  // moments and for singing on signed out.
  const recordingsTold = useRef<number | null>(null);
  useEffect(() => {
    if (!user || user.saveRecordings === undefined) return; // (a backend from before)
    if (user.saveRecordings !== null) { storeSaveRecordings(user.saveRecordings); return; }
    if (loadSaveRecordings() || recordingsTold.current === user.id) return;
    recordingsTold.current = user.id;
    updateAccount({ saveRecordings: false }).catch(() => { recordingsTold.current = null; /* offline: the next answer to /auth/me tries again */ });
  }, [user]);

  // So is the voice for duets (logic/voices.ts): one picked in this browser goes to an account that has none
  const voiceTold = useRef<number | null>(null);
  useEffect(() => {
    if (!user || user.duetVoice === undefined) return; // (a backend from before)
    if (user.duetVoice !== null) { storeVoice(user.duetVoice); return; }
    const duetVoice = loadVoice();
    if (!duetVoice || voiceTold.current === user.id) return;
    voiceTold.current = user.id;
    updateAccount({ duetVoice }).catch(() => { voiceTold.current = null; });
  }, [user]);

  // The playlists are the account's while it is signed in (logic/playlists.ts), this browser's when signed out
  useEffect(() => { setPlaylistsAccount(user?.id ?? null); }, [user?.id]);

  const logout = useCallback(async () => {
    // a change still on its way goes while the cookie is there (not waited for long: offline, signing out still works)
    await Promise.race([flushPlaylists().catch(() => {}), new Promise(resolve => setTimeout(resolve, 3000))]);
    try { await apiLogout(); } catch { /* cookie is cleared server-side; state is reset regardless */ }
    storeVoice(null); // (whoever signs in here next has a voice of their own)
    signedIn(null);
  }, [signedIn]);

  const value = useMemo((): AuthContextValue => ({ user, loading, best, refresh, refreshBest, setUser: signedIn, logout }), [user, loading, best, refresh, refreshBest, signedIn, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
