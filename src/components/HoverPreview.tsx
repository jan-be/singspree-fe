import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { arrowsMoveFocus } from '../logic/spatialNav';
import { CAPTION_RELOAD_STATES, disableCaptions, loadYouTubeApi, YT_HOST } from '../logic/youtubeApi';
import { SpeakerIcon } from './Icons';
import type { YouTubePlayer } from '../types/youtube';

/**
 * A song card's video while the mouse rests on its picture, or the arrow keys' focus on the card, with its sound,
 * from the song's chorus on (`preview`, the second the backend worked out from the chart: songPreviews.ts). The
 * entry page's cards: the grid, "For you" and the season's row.
 *
 *   <PreviewStage> …the cards… </PreviewStage>
 *   const hover = useHoverPreview(song.videoId, song.preview);
 *   <Link …> <div className="relative aspect-video …" {...hover}> <img … /> </div> … </Link>
 *
 * A mouse, or the keys (a keyboard, a TV's remote: logic/spatialNav.ts); a finger has neither hover nor a focus
 * to show. Nothing is fetched from YouTube before the mouse or the focus has rested (REST_MS): passing over the
 * grid, or stepping through it, loads no player.
 *
 * Which card, when both are somewhere: the one the mouse is on, else the focused one. But the arrows scroll the
 * page, and cards slide under a mouse that lies where it was left: from an arrow's press on, the focus alone
 * counts, until the mouse really moves (or its wheel turns). A focused card scrolled out of sight is silent.
 *
 * One player for all the cards, laid over the picture whose turn it is (a layer of the stage: an iframe that is
 * moved in the page loads again). A player per card took some 2.5 s to start a video in its middle, where a chorus
 * is; the one there is needs 0.3 s for the next video, so a picture moves 0.75 s after the mouse came (1.5 s the
 * first time in a page). It is YouTube's own, as on the party page (the same host, the API from our server), shown
 * once it plays; clicks go through it to the card.
 *
 * Sound: a browser lets a page play sound only once someone has clicked or typed in it (an arrow's press counts).
 * Before that YouTube reports the start as blocked, and the video plays without sound, a crossed-out speaker in
 * its corner.
 */

/** The mouse rests on a picture, or the focus on a card, this long before its video is fetched */
const REST_MS = 450;
/** A player just made starts its first video this long after it is ready: asked sooner for the middle of a video,
 * YouTube keeps it waiting two seconds. Measured in Chrome, from the load to the picture: 2.3 s after 150 ms,
 * 2.4 s once in three after 250 ms, 0.3 s after 350 ms and more (claude-generated/hover-preview/fresh.mjs) */
const FRESH_MS = 400;

/** YouTube's player with what only this file calls on it */
type PreviewPlayer = YouTubePlayer & {
  destroy(): void;
  stopVideo(): void;
  loadVideoById(video: { videoId: string; startSeconds: number }): void;
  getVideoUrl?(): string;
  getIframe?(): HTMLIFrameElement;
  unloadModule?(module: string): void;
  addEventListener?(event: string, listener: () => void): void;
};
type PlayerEvent = { target: PreviewPlayer; data?: number };
type PlayerMaker = new (target: HTMLElement, options: object) => PreviewPlayer;

/** A card's picture and the video that goes over it */
interface Card { box: HTMLElement; videoId: string; start: number }
type By = 'mouse' | 'keys';

/** What the cards tell the stage they are on */
interface Stage {
  /** the mouse came onto this picture, or the keys' focus onto its card */
  on(by: By, card: Card): void;
  /** …and left it (or the card is gone) */
  off(by: By, box: HTMLElement): void;
}
const StageContext = createContext<Stage | null>(null);

/** The volume the party page was left at (its slider's key): a preview is as loud as the last song, and the player
 * is left at the level that page reads back from it */
function appVolume() {
  try {
    const v = localStorage.getItem('singspree_volume');
    return v === null ? 100 : Math.max(0, Math.min(100, Number(v) || 0));
  } catch { return 100; }
}

/** Around the cards: where their one preview player lives. Cards outside a stage have no preview. */
export function PreviewStage({ children }: { children: ReactNode }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const holderRef = useRef<HTMLDivElement>(null); // YouTube's iframe goes in here: React puts nothing in it
  const [playing, setPlaying] = useState(false);
  // the browser held the sound back (nobody has clicked in the page yet): the video plays without, and says so
  const [silent, setSilent] = useState(false);

  const [stage, open] = useMemo(() => {
    let player: PreviewPlayer | null = null; // once it is ready
    let making = false;
    let readyAt = 0;
    let gone = false;
    let wanted: Card | null = null; // the card whose video is over its picture, or about to be
    let loadTimer: number | undefined;
    let watcher: ResizeObserver | null = null;
    let destroy = () => {};
    // What the cards have told: where the mouse is, and where the keys' focus
    let mouseOn: Card | null = null;
    let keysOn: Card | null = null;
    let keysSeen = false; // the focused card is on the screen, half of it at least
    let sight: IntersectionObserver | null = null;
    // An arrow moved the focus last: only the focus counts, until the mouse moves
    let keysLead = false;
    let lay: { x: number; y: number } | null = null; // where the mouse lies meanwhile, once an event has told
    let resting: Card | null = null; // the card whose turn it is, from the moment it became so
    let restTimer: number | undefined;

    /** The layer onto the picture, corners and all */
    const place = () => {
      const stageEl = stageRef.current;
      const layer = layerRef.current;
      if (!wanted || !stageEl || !layer) return;
      const box = wanted.box.getBoundingClientRect();
      const within = stageEl.getBoundingClientRect();
      layer.style.left = `${box.left - within.left}px`;
      layer.style.top = `${box.top - within.top}px`;
      layer.style.width = `${box.width}px`;
      layer.style.height = `${box.height}px`;
      layer.style.borderRadius = getComputedStyle(wanted.box).borderRadius;
    };

    const load = () => {
      loadTimer = undefined;
      if (!player || !wanted) return;
      const volume = appVolume();
      setSilent(volume <= 0);
      try {
        // A player starts as the last one was left, and the party page leaves it silent after a song with stems
        if (volume > 0) { player.unMute(); player.setVolume(volume); } else player.mute();
        player.loadVideoById({ videoId: wanted.videoId, startSeconds: wanted.start });
      } catch { /* the player is going */ }
    };
    const loadSoon = () => {
      if (!player || !wanted) return;
      clearTimeout(loadTimer);
      loadTimer = window.setTimeout(load, Math.max(0, readyAt + FRESH_MS - performance.now()));
    };

    const make = () => {
      if (player || making || gone) return;
      making = true;
      loadYouTubeApi().then(() => {
        // (no API from our server in time: no preview, rather than YouTube's own script and its cookies for a hover)
        const Player = window.YT?.Player as PlayerMaker | undefined;
        if (gone || typeof Player !== 'function' || !holderRef.current) { making = false; return; }
        const target = document.createElement('div');
        holderRef.current.appendChild(target);
        const made = new Player(target, {
          host: YT_HOST,
          width: '100%',
          height: '100%',
          // as the party page's player: no controls, no related videos, no fullscreen, no annotations
          playerVars: { controls: 0, rel: 0, fs: 0, iv_load_policy: 3, playsinline: 1, disablekb: 1, origin: window.location.origin },
          events: {
            onReady: (e: PlayerEvent) => {
              if (gone) return;
              player = e.target;
              readyAt = performance.now();
              try { e.target.getIframe?.().setAttribute('tabindex', '-1'); } catch { /* */ }
              // no captions over a picture this small, as on the party page
              disableCaptions(e.target);
              try { e.target.addEventListener?.('onApiChange', () => disableCaptions(e.target)); } catch { /* */ }
              loadSoon();
            },
            // The browser would not start it with sound: without
            onAutoplayBlocked: (e: PlayerEvent) => {
              if (gone || !wanted) return;
              setSilent(true);
              try { e.target.mute(); e.target.playVideo(); } catch { /* */ }
            },
            onStateChange: (e: PlayerEvent) => {
              if (gone) return;
              if (e.data !== undefined && CAPTION_RELOAD_STATES.has(e.data)) disableCaptions(e.target);
              if (!wanted) return; // the last card's video winding down
              let url = '';
              try { url = e.target.getVideoUrl?.() ?? ''; } catch { /* */ }
              if (e.data === 1 && (!url || url.includes(wanted.videoId))) setPlaying(true);
              else if (e.data === 0) setPlaying(false); // over: the picture again
            },
            onError: () => { if (!gone) setPlaying(false); }, // gone, or not to be embedded: the picture stays
          },
        });
        destroy = () => { try { made.destroy(); } catch { /* */ } };
      });
    };

    const hide = () => {
      if (!wanted) return;
      wanted = null;
      clearTimeout(loadTimer);
      watcher?.disconnect();
      stageRef.current?.removeEventListener('scroll', place, true);
      // No room taken while there is nothing to show: left where the last card was, it would stick out of a page
      // that has become narrower or shorter since (a window made small, a search), which then scrolls into nothing
      layerRef.current?.removeAttribute('style');
      setPlaying(false);
      try { player?.stopVideo(); } catch { /* */ }
    };
    const show = (card: Card) => {
      if (gone) return;
      wanted = card;
      setPlaying(false);
      place();
      // the cards move under a resting mouse when a row above them arrives, and with a row that scrolls sideways
      watcher?.disconnect();
      if (stageRef.current && typeof ResizeObserver === 'function') {
        watcher = new ResizeObserver(place);
        watcher.observe(stageRef.current);
      }
      stageRef.current?.addEventListener('scroll', place, { capture: true, passive: true });
      if (player) loadSoon(); else make();
    };

    /** Whose turn it is by what the cards have told; a new one's video after it has rested there */
    const settle = () => {
      const focused = keysSeen ? keysOn : null;
      const next = keysLead ? focused : mouseOn ?? focused;
      if (next?.box === resting?.box && next?.videoId === resting?.videoId) return;
      clearTimeout(restTimer);
      hide();
      resting = next;
      if (next) restTimer = window.setTimeout(() => show(next), REST_MS);
    };

    // The mouse has the say again once it moves. Not by what a page sliding under it sets off: that comes from
    // where the mouse lies, as the first event after the arrow's press tells.
    const mouseMoved = (e: globalThis.PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      if (!lay) { lay = { x: e.screenX, y: e.screenY }; return; }
      if (lay.x !== e.screenX || lay.y !== e.screenY) mouseLeads();
    };
    const mouseLeads = () => {
      if (!keysLead) return;
      keysLead = false;
      window.removeEventListener('pointermove', mouseMoved);
      window.removeEventListener('wheel', mouseLeads);
      settle();
    };
    const keysTakeLead = () => {
      lay = null;
      if (keysLead) return;
      keysLead = true;
      window.addEventListener('pointermove', mouseMoved, { passive: true });
      window.addEventListener('wheel', mouseLeads, { passive: true });
    };

    const on = (by: By, card: Card) => {
      if (gone) return;
      if (by === 'mouse') mouseOn = card;
      else {
        keysOn = card;
        keysTakeLead();
        // No mouse leaves a focused card when the page is scrolled away from it
        keysSeen = true;
        sight?.disconnect();
        if (typeof IntersectionObserver === 'function') {
          sight = new IntersectionObserver(entries => {
            const seen = entries[entries.length - 1]!.intersectionRatio >= 0.5;
            if (seen !== keysSeen) { keysSeen = seen; settle(); }
          }, { threshold: 0.5 });
          sight.observe(card.box);
        }
      }
      settle();
    };
    const off = (by: By, box: HTMLElement) => {
      if (by === 'mouse') { if (mouseOn?.box === box) mouseOn = null; }
      else if (keysOn?.box === box) { keysOn = null; sight?.disconnect(); }
      settle();
    };
    // A preview never sings on in a tab or window the user has left
    const away = () => {
      if (!document.hidden && document.hasFocus()) return;
      mouseOn = keysOn = null;
      sight?.disconnect();
      settle();
    };

    const stage: Stage = { on, off };
    /** While the stage is in the page; returns what ends it, player and all */
    const open = () => {
      gone = false;
      document.addEventListener('visibilitychange', away);
      window.addEventListener('blur', away);
      return () => {
        gone = true;
        mouseOn = keysOn = null;
        sight?.disconnect();
        mouseLeads(); // (its listeners off the window)
        settle(); // no card's turn: the timers stopped, the video too
        document.removeEventListener('visibilitychange', away);
        window.removeEventListener('blur', away);
        destroy();
        destroy = () => {};
        player = null;
        making = false;
      };
    };
    return [stage, open] as const;
  }, []);
  useEffect(() => open(), [open]);

  return (
    <StageContext.Provider value={stage}>
      <div ref={stageRef} className="relative">
        {children}
        <div
          ref={layerRef}
          aria-hidden="true"
          className={`absolute left-0 top-0 w-0 h-0 overflow-hidden pointer-events-none bg-black ${playing ? 'opacity-100 transition-opacity duration-300' : 'opacity-0'}`}
        >
          <div ref={holderRef} className="absolute inset-0 [&>iframe]:block [&>iframe]:w-full [&>iframe]:h-full" />
          {/* the picture's own edge, as on the cards */}
          <div className="absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-white/10" />
          {silent && (
            <span className="absolute bottom-2 right-2 rtl:right-auto rtl:left-2 h-6 w-6 rounded-full bg-black/70 text-white flex items-center justify-center">
              <SpeakerIcon level={0} size={13} />
            </span>
          )}
        </div>
      </div>
    </StageContext.Provider>
  );
}

/**
 * What a card's picture box takes for its preview: the mouse on it, and the arrow keys' focus on the link or
 * button around it (the card: that is what the arrows focus). Nothing for a song without a video or without a
 * known start, and outside a PreviewStage.
 *
 * The arrows' focus only (spatialNav.ts), not Tab's: a screen reader moves the focus through the cards while it
 * reads them out, and music over its voice at each one is no help.
 */
export function useHoverPreview(videoId: string | null | undefined, start: number | undefined) {
  const stage = useContext(StageContext);
  const ref = useCallback((box: HTMLElement | null) => {
    const card = box?.closest<HTMLElement>('a, button');
    if (!box || !card || !stage || !videoId || typeof start !== 'number') return;
    const focused = () => { if (arrowsMoveFocus()) stage.on('keys', { box, videoId, start }); };
    const left = () => stage.off('keys', box);
    card.addEventListener('focus', focused);
    card.addEventListener('blur', left);
    return () => {
      card.removeEventListener('focus', focused);
      card.removeEventListener('blur', left);
      // the card goes (another search, another page) with the mouse or the focus on it
      stage.off('keys', box);
      stage.off('mouse', box);
    };
  }, [stage, videoId, start]);

  if (!stage || !videoId || typeof start !== 'number') return {};
  return {
    ref,
    onPointerEnter: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse') stage.on('mouse', { box: e.currentTarget, videoId, start });
    },
    onPointerLeave: (e: PointerEvent<HTMLElement>) => stage.off('mouse', e.currentTarget),
  };
}
