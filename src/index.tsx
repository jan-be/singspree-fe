// First: a visitor moving over from singpro.app brings their storage and session (moveIn.ts),
// and storage keys from before the rename get their new names, before anything reads them
import { moveIn } from './logic/moveIn';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './i18n/i18n'; // Initialize i18n before rendering
// Self-hosted (no Google Fonts request): only the subsets a page's text needs are fetched
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './index.css';
import MyRouter from "./MyRouter";
import ConfirmDialog from "./components/ConfirmDialog";
import { AuthProvider } from "./logic/AuthContext";
import { NotificationsProvider } from "./logic/NotificationsContext";
import { syncPitchGpuFlagFromUrl } from "./logic/pitchGpuFlag";
import { syncVideoScaleFromUrl } from "./logic/videoScale";
import { syncDebugFlagFromUrl, isDebugEnabled, installDebugHooks } from "./logic/debugLog";
import { syncAudioLatencyFromUrl } from "./logic/audioLatencyFlag";
import { captureReferrer } from "./logic/referrer";
import { inAndroidApp } from "./logic/androidApp";
import { syncMicFlagsFromUrl } from "./logic/fastPitchFlag";
import { syncSpeakerNetFlagFromUrl } from "./logic/speakerNetFlag";
import { watchInstallPrompt } from "./logic/installPrompt";
import { installSpatialNav } from "./logic/spatialNav";
import { applySeason } from "./seasons/seasons";
import { watchOutboundClicks } from "./logic/outboundClicks";

// ?gpu=1 / ?gpu=0 on any URL switches the opt-in GPU pitch detection for this browser
syncPitchGpuFlagFromUrl();
// ?videoscale=2 / =1 fixes the YouTube player's size for this browser, =0 leaves it to the frame watch (videoScale.ts)
syncVideoScaleFromUrl();
// ?debug=1 / ?debug=0 turns the on-page debug console (DebugOverlay) on or off for this browser
syncDebugFlagFromUrl();
if (isDebugEnabled()) installDebugHooks();
// ?latency=playback asks the stems' Web Audio for a large output buffer on this browser (?latency=0: the default)
syncAudioLatencyFromUrl();
// ?fastpitch=0 leaves out the earlier pitch at the line's head, ?earlycontext=1 starts Safari's AudioContext before the mic (fastPitchFlag.ts)
syncMicFlagsFromUrl();
// ?speakernet=0 / =1: an admin's browser without the speaker network that is on trial, or with it again (speakerNetFlag.ts)
syncSpeakerNetFlagFromUrl();
// Before the router runs: a client-side navigation clears document.referrer
captureReferrer();
// The Google Play app shows only in the first page's referrer: noted for the session now (androidApp.ts)
inAndroidApp();
// The browser offers adding SingSpree to the home screen once, early: kept for the entry page (after a long party)
watchInstallPrompt();
// The arrow keys (a TV remote's D-pad) move the focus from control to control, as on youtube.com/tv
installSpatialNav();
// Halloween and the like: the season's colours on the page while its dates last (src/seasons, ?season=<id> to preview one)
applySeason();
// Clicks on links to other sites (Product Hunt, Instagram, TikTok, the stores...), for the admin page (outboundClicks.ts)
watchOutboundClicks();

const container = document.getElementById('root');
if (!container) throw new Error('The page has no #root to render into'); // (index.html has it)
const root = ReactDOM.createRoot(container);
// After a handed-over session is in place (at once without one): /auth/me and the WebSocket carry its cookies
moveIn.finally(() => root.render(
  <React.StrictMode>
    <AuthProvider>
      <NotificationsProvider>
        <MyRouter />
        <ConfirmDialog />
      </NotificationsProvider>
    </AuthProvider>
  </React.StrictMode>
));
