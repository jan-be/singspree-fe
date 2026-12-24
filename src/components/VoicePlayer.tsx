import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { clock } from "../logic/songSocial";
import { holdSong } from "../logic/songHold";

// One recording at a time: starting one stops the one that plays. While one plays the song waits (logic/songHold.ts)
let playing: HTMLAudioElement | null = null;
/** `audio` plays now (or, null, nothing does) */
const nowPlaying = (audio: HTMLAudioElement | null) => {
  playing = audio;
  holdSong(audio !== null);
};

export interface VoicePlayerProps {
  /** the recording: the API's path, or an object URL of one not posted yet */
  src: string;
  seconds: number;
  /** the waveform, 0..100 per bar */
  peaks: readonly number[];
  className?: string;
}

/**
 * A voice comment: a round play button, the recording's waveform (the played
 * part lit; a click on it goes there) and its length. The audio is fetched
 * on the first play, not with the page. The song on the page pauses while it
 * plays and goes on after it.
 */
const VoicePlayer = ({ src, seconds, peaks, className = '' }: VoicePlayerProps) => {
  const { t } = useTranslation();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0); // seconds played

  useEffect(() => () => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    if (playing === audio) nowPlaying(null);
    audioRef.current = null;
  }, [src]);

  // While it plays, the lit part follows the audio's clock (timeupdate alone comes four times a second)
  useEffect(() => {
    if (!on) return undefined;
    let frame = 0;
    const tick = () => {
      setAt(audioRef.current?.currentTime ?? 0);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [on]);

  const audio = () => {
    if (audioRef.current) return audioRef.current;
    const a = new Audio(src);
    a.preload = 'auto';
    // (stopped for another recording, `playing` is that one already: the song stays held)
    const over = () => { setOn(false); if (playing === a) nowPlaying(null); };
    a.addEventListener('play', () => setOn(true));
    a.addEventListener('pause', over);
    a.addEventListener('ended', () => { over(); setAt(0); a.currentTime = 0; });
    audioRef.current = a;
    return a;
  };

  const toggle = () => {
    const a = audio();
    if (!a.paused) { a.pause(); return; }
    if (playing && playing !== a) playing.pause();
    nowPlaying(a);
    a.play().catch(() => { setOn(false); if (playing === a) nowPlaying(null); });
  };

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const to = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * seconds;
    const a = audio();
    a.currentTime = to;
    setAt(to);
    if (a.paused) toggle();
  };

  const played = seconds > 0 ? Math.min(1, at / seconds) : 0;
  const bars = peaks.length ? peaks : Array.from({ length: 48 }, () => 12);

  return (
    <div dir="ltr" className={`inline-flex items-center gap-3 max-w-full rounded-full bg-white/[0.07] ring-1 ring-inset ring-white/[0.1] pl-1.5 pr-4 py-1.5 ${className}`} data-voice-player="">
      <button
        type="button"
        onClick={toggle}
        aria-label={on ? t('bottom.pause') : t('watch.playVoice')}
        title={on ? t('bottom.pause') : t('watch.playVoice')}
        className="fill-hot w-9 h-9 rounded-full grid place-items-center flex-shrink-0 cursor-pointer transition-transform active:scale-95"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          {on ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8.5 5.5v13l10-6.500z" />}
        </svg>
      </button>
      <div onClick={seek} className="h-8 flex items-center gap-[2px] cursor-pointer min-w-0" aria-hidden="true">
        {bars.map((p, i) => (
          <span
            key={i}
            className={`w-[3px] min-w-px shrink rounded-full transition-colors duration-100 ${(i + 0.5) / bars.length <= played ? 'bg-hot' : 'bg-white/35'}`}
            style={{ height: `${Math.max(10, p)}%` }}
          />
        ))}
      </div>
      <span className="text-xs font-medium tabular-nums text-white/70 flex-shrink-0">{clock(on || at > 0 ? at : seconds)}</span>
    </div>
  );
};

export default VoicePlayer;
