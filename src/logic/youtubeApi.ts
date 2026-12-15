import { apiUrl } from '../GlobalConsts';

/**
 * YouTube's player API, without YouTube's cookies.
 *
 * react-youtube (youtube-player) gets the API from https://www.youtube.com/iframe_api, and that one request is where
 * a visitor's YouTube cookies come from: the player itself is on youtube-nocookie.com and sets none. It asks only when
 * the API is not in the page yet, so VideoPlayer waits for this first: the same file from our own server (backend
 * youtubeLoader.ts), which then fetches the real script as ever.
 *
 * No answer from us, or none in time: the library goes to YouTube itself, as it always did. A video with its cookies
 * beats a black stage.
 */
const WAIT_MS = 4000;

/** YouTube's privacy-enhanced mode: every player of ours is served from youtube-nocookie.com and sets no cookies.
 * It does keep data in the browser's local storage and IndexedDB. */
export const YT_HOST = 'https://www.youtube-nocookie.com';

// The lyrics are ours; YouTube's captions must never appear on top of the
// video. There is no player parameter that forces them off (cc_load_policy can
// only force them on, and the viewer's YouTube preference wins otherwise), so
// the captions module is unloaded through the API: on ready, whenever a video
// is (re)started or cued, and whenever the player reports it loaded a module.
export const disableCaptions = (player: { unloadModule?(module: string): void }) => {
  for (const mod of ['captions', 'cc']) {
    try { player.unloadModule?.(mod); } catch { /* module not loaded */ }
  }
};
export const CAPTION_RELOAD_STATES = new Set([-1, 1, 5]); // unstarted, playing, cued

/** Whether the API is in the page */
export const youTubeApiThere = () => typeof window.YT?.Player === 'function';

let loading: Promise<void> | null = null;

/** Resolves when the API is in the page, or when it is time to let the library get it. Once per page. */
export function loadYouTubeApi(waitMs = WAIT_MS): Promise<void> {
  if (youTubeApiThere()) return Promise.resolve();
  loading ??= new Promise<void>(resolve => {
    const before = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { before?.(); resolve(); };
    const script = document.createElement('script');
    script.src = `${apiUrl}/yt-api.js`;
    script.async = true;
    script.onerror = () => resolve();
    document.head.appendChild(script);
    setTimeout(resolve, waitMs);
  });
  return loading;
}

/** For tests: forget the load */
export const resetYouTubeApi = () => { loading = null; };
