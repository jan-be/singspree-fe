import { BrowserRouter as Router, Route, Routes, Navigate, useParams, useLocation } from "react-router-dom";
import React, { useEffect, useState } from "react";
import i18n, { supportedLanguages } from "./i18n/i18n";
import AndroidPage from "./pages/AndroidPage";
import IosPage from "./pages/IosPage";
import FireTvPage from "./pages/FireTvPage";
import ContactPage from "./pages/compliance/ContactPage";
import PrivacyPolicyPage from "./pages/compliance/PrivacyPolicyPage";
import TermsOfServicePage from "./pages/compliance/TermsOfServicePage";
import PartyPage from "./pages/PartyPage";
import EntryPage from "./pages/EntryPage";
import JoinPage from "./pages/JoinPage";
import NotFoundPage from "./pages/NotFoundPage";
import ProfilePage from "./pages/ProfilePage";
import SettingsPage from "./pages/SettingsPage";
import UnsubscribePage from "./pages/UnsubscribePage";
import AdminPage from "./pages/AdminPage";
import { useAuth } from "./logic/AuthContext";
import ChartJobPill from "./components/ChartJobPill";
import SignInDialog from "./components/SignInDialog";
import ShareLanding from "./components/ShareLanding";
import { landingDone, pendingLanding } from "./logic/shareLinks";
import { isSignInPath, SignInOpen, type SignInState } from "./logic/signIn";

/**
 * Sets the document title for a route. (Language is not part of the URL any
 * more — i18n.ts keeps <html lang> in sync with the detected/selected language.)
 */
const Page = ({ title, children }: { title: string; children: React.ReactNode }) => {
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
  return children;
};

/**
 * /{lang} is the home page in that language (it exists per language so search
 * engines can rank it for each language; songs have a single URL). Switch the
 * UI to that language and show the entry page under this URL.
 */
const LangHome = () => {
  const { lang = '' } = useParams(); // the route's own segment: always there
  const location = useLocation();
  useEffect(() => {
    if (supportedLanguages.includes(lang) && i18n.language !== lang) i18n.changeLanguage(lang);
  }, [lang]);
  if (!supportedLanguages.includes(lang)) return <NotFoundPage />;
  if (lang === 'en') {
    // English lives at /: switched here, before leaving, as LegacyLangRedirect does
    // (/ itself keeps whatever language was set)
    if (i18n.language !== 'en') i18n.changeLanguage('en');
    return <Navigate to={`/${location.search}${location.hash}`} replace />;
  }
  return <Page title="SingSpree – Free Online Karaoke with Friends"><EntryPage /></Page>;
};

/**
 * Legacy /{lang}/... URLs → bare path (301 in nginx; this covers the dev server
 * and in-app navigation), keeping the language the link was in. Unknown first
 * segments fall through to the 404 page.
 */
const LegacyLangRedirect = () => {
  const { lang = '' } = useParams(); // the route's own segment: always there
  const location = useLocation();

  if (!supportedLanguages.includes(lang)) {
    return <NotFoundPage />;
  }
  if (i18n.language !== lang) i18n.changeLanguage(lang);
  const rest = location.pathname.replace(/^\/[^/]+/, '') || '/';
  return <Navigate to={`${rest}${location.search}${location.hash}`} replace />;
};

// /me → the signed-in user's profile (or the sign-in page)
const MeRedirect = () => {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <Navigate to={user ? `/u/${encodeURIComponent(user.username)}` : '/login?next=%2Fme'} replace />;
};

// Legacy /mic/:partyId/:username route — redirect to join page
const MicRedirect = () => {
  const { partyId } = useParams();
  return <Navigate to={`/join/${partyId}`} replace />;
};

// Redirect old slug URLs: /sing/:slug/:songId → /sing/:songId
const SlugRedirect = () => {
  const { songId } = useParams();
  const location = useLocation();
  return <Navigate to={`/sing/${songId}${location.search}${location.hash}`} replace />;
};

/**
 * A song's page: its party (PartyPage), unless a singer's share link opened
 * this tab, which first shows who sent it and asks to sing (ShareLanding,
 * logic/shareLinks.ts); the answer starts the party here. Never in the way
 * of a party the tab is joining (the join page sends its party along).
 */
const SongRoute = () => {
  const { songId } = useParams();
  const location = useLocation();
  const [, setAnswered] = useState(0);
  const landing = location.state?.partyId ? null : pendingLanding(songId);
  if (landing) return <ShareLanding key={landing.code} songId={songId} code={landing.code} onSing={() => { landingDone(); setAnswered(n => n + 1); }} />;
  return <PartyPage />;
};

/** Under the sign-in popup opened by itself */
const HOME = { pathname: '/', search: '', hash: '', state: null, key: 'default' };

/**
 * Every page, and the sign-in popup over the one it was opened on
 * (logic/signIn.ts): the page underneath is told its own address, so it stays
 * mounted, a party with its song and microphones included. The popup opened
 * by itself has the front page there.
 */
const Pages = () => {
  const location = useLocation();
  const signingIn = isSignInPath(location.pathname);
  const under = signingIn ? (location.state as SignInState | null)?.background ?? HOME : location;
  return <SignInOpen.Provider value={signingIn}>
    {/* (always with `location`: only now and then, React would take the page for another one and start it over) */}
    <Routes location={under}>
      <Route path="/android" element={<Page title="SingSpree for Android"><AndroidPage /></Page>} />
      <Route path="/ios" element={<Page title="SingSpree for iOS"><IosPage /></Page>} />
      <Route path="/firetv" element={<Page title="SingSpree for Fire TV"><FireTvPage /></Page>} />
      <Route path="/contact" element={<Page title="Contact | SingSpree"><ContactPage /></Page>} />
      <Route path="/privacy-policy" element={<Page title="Privacy Policy | SingSpree"><PrivacyPolicyPage /></Page>} />
      <Route path="/tos" element={<Page title="Terms of Service | SingSpree"><TermsOfServicePage /></Page>} />
      {/* /j/: the short form the QR code carries (referrer.ts partyJoinUrl) */}
      <Route path="/j/:partyId" element={<Page title="Join Party | SingSpree"><JoinPage /></Page>} />
      <Route path="/join/:partyId" element={<Page title="Join Party | SingSpree"><JoinPage /></Page>} />
      <Route path="/u/:username" element={<ProfilePage />} />
      <Route path="/settings" element={<SettingsPage />} />
      {/* The "Unsubscribe" button of our e-mails (backend notifyMail.ts) */}
      <Route path="/unsubscribe" element={<Page title="E-mail notifications | SingSpree"><UnsubscribePage /></Page>} />
      <Route path="/me" element={<MeRedirect />} />
      <Route path="/admin/:tab?" element={<AdminPage />} />
      <Route path="/mic/:partyId/:username" element={<MicRedirect />} />
      <Route path="/sing/:slug/:songId" element={<SlugRedirect />} />
      <Route path="/sing/:songId" element={<SongRoute />} />
      <Route path="/" element={<Page title="SingSpree – Free Online Karaoke with Friends"><EntryPage /></Page>} />

      {/* Home page per language (/de/); legacy language-prefixed page URLs (/de/sing/…) */}
      <Route path="/:lang" element={<LangHome />} />
      <Route path="/:lang/*" element={<LegacyLangRedirect />} />

      {/* Catch-all: 404 */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    {/* Charts asked for on the home page follow the user to every page until sung or queued */}
    <ChartJobPill pathname={under.pathname} />
    {signingIn && <SignInDialog />}
  </SignInOpen.Provider>;
};

const MyRouter = () => <Router><Pages /></Router>;

export default MyRouter;
