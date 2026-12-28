import { useEffect, useId, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { PLAYER_COLOR_PALETTE, hueToCss } from '../logic/playerColor';
import { DEFAULT_DIFFICULTY, DIFFICULTIES, TOLERANCE, type Difficulty } from '../logic/difficulty';
import { NAME_MAX, nameProblem, type ExtraMicSlot, type ExtraSingerState } from '../logic/extraSingers';
import { useCloseOnPressOutside } from '../logic/useCloseOnPressOutside';
import type { VoiceLinkState } from '../logic/voiceLink';
import { VOICE_CHOICES, choiceOf, partOrder, partText, voicesOf, type DuetPart, type Singers, type VoiceChoice } from '../logic/voices';

/** An extra microphone's state: its singer's (extraSingers.ts), or the page's 'sameDevice' (two on one input) */
export type ExtraMicState = ExtraSingerState | { phase: 'off'; error: 'sameDevice'; stats: null };

/** A microphone's voice on the host's speakers: its switch, and its connection there (null: it plays on this page) */
export interface MicVoice {
  on: boolean;
  onChange: (on: boolean) => void;
  link: Partial<VoiceLinkState> | null;
}

export interface MicSettingsProps {
  /** the name sung under, and what goes with changing it; left out where there are no others */
  name?: {
    value: string;
    /** its slot's id, '' for this page's own singer */
    id: string;
    slots: readonly ExtraMicSlot[];
    /** the names others in the party sing under */
    taken: readonly string[];
    onChange: (name: string) => void;
  };
  /** whether it is this page's own singer; left out: somebody else here is */
  me?: { on: boolean; onChange: (on: boolean) => void };
  /** a duet on stage: the part sung into it, and whose the two are */
  part?: { value: DuetPart; onChange: (part: DuetPart) => void; singers: Singers };
  /** the voice its singer picked for themselves, which gives them their part of a duet */
  choice: VoiceChoice | null;
  onChoice: (choice: VoiceChoice | null) => void;
  color: number;
  onColor: (hue: number) => void;
  difficulty: Difficulty;
  onDifficulty?: (level: Difficulty) => void;
  /** left out: the party has no voices on the speakers */
  voice?: MicVoice;
  micActive: boolean;
  /** an added microphone's */
  state?: ExtraMicState;
}

/** How a voice on the speakers is doing, where there is something to say: null on the host's own page */
const voiceLine = ({ on, link }: MicVoice, micActive: boolean, t: TFunction): [text: string, tone: string] | null => {
  if (!on || !link) return null;
  if (link.phase === 'on') return link.route === 'relay' ? [t('voices.onSpeakersRelayed'), 'text-neon-green'] : [t('voices.onSpeakers'), 'text-neon-green'];
  if (link.phase === 'failed') return [link.reason === 'no_answer' ? t('voices.noAnswer') : link.reason ? t('voices.noPath') : t('voices.failed'), 'text-red-400'];
  if (link.phase === 'connecting') return [t('voices.connecting'), 'text-neon-cyan'];
  return [micActive ? t('voices.withSong') : t('voices.withMic'), 'text-white/50'];
};

/**
 * What there is to set for one microphone, inside its tile (MicPicker.tsx): who
 * sings into it, their colour and voice, their difficulty, and whether they
 * come out of the speakers. The voice is theirs on every song; with a duet on
 * stage its two parts are in that row, called by whose voices they are.
 */
const MicSettings = ({ name, me, part, choice, onChoice, color, onColor, difficulty, onDifficulty, voice, micActive, state }: MicSettingsProps) => {
  const { t, i18n } = useTranslation();
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const singer = name?.value ?? '';
  const [typed, setTyped] = useState(singer);
  useEffect(() => { setTyped(singer); }, [singer]);
  // "You" was just turned off: the name it had. The guest's is typed next, over the one given, once that is in the field
  const wasYou = useRef<string | null>(null);
  useEffect(() => {
    if (wasYou.current === null || wasYou.current === singer || typed !== singer) return;
    wasYou.current = null;
    field.current?.focus();
    field.current?.select();
  }, [singer, typed]);
  const [choosing, setChoosing] = useState(false);
  const colors = useRef<HTMLDivElement>(null);
  useCloseOnPressOutside(choosing, setChoosing, colors);
  const problem = name ? nameProblem(typed, name.id, name.slots, name.taken) : null;
  const commit = () => { if (!problem && typed.trim() !== singer) name?.onChange(typed.trim()); };
  const error = problem ? t(problem === 'taken' ? 'mic.nameTaken' : 'mic.nameEmpty')
    : state?.error === 'taken' ? t('mic.nameTaken')
      : state?.error === 'sameDevice' ? t('mic.sameDevice')
        : state?.error ? t(`mic.error.${state.error}`) : null;
  const voiceState = voice && voiceLine(voice, micActive, t);
  const at = DIFFICULTIES.indexOf(difficulty);
  const voices = part && voicesOf(part.singers);
  const options = part && voices
    ? partOrder(voices).map(p => ({
      key: `part ${p}`, text: partText(t, p, voices), name: part.singers[p]?.name, on: part.value === p,
      press: () => { part.onChange(p); const own = choiceOf(p, voices); if (own && own !== choice) onChoice(own); },
    }))
    : VOICE_CHOICES.map(v => ({ key: v, text: t(`voice.${v}`), name: null, on: choice === v, press: () => onChoice(choice === v ? null : v) }));
  // The colour it has, in the voices' row; a press on it puts all of them in that row's place until one is chosen
  const dot = (
    <button
      type="button"
      aria-expanded={false}
      aria-label={t('mic.color')}
      title={t('mic.color')}
      data-mic-color=""
      onClick={() => setChoosing(true)}
      className="size-6 shrink-0 rounded-full cursor-pointer transition-shadow ring-1 ring-white/30 hover:ring-2 hover:ring-white"
      style={{ background: hueToCss(color) }}
    />
  );
  const choices = (
    <div ref={colors} role="group" aria-label={t('mic.color')} className="flex flex-1 min-w-0 -mx-0.5" data-mic-colors="">
      {PLAYER_COLOR_PALETTE.map((h, i) => (
        <button
          key={h}
          type="button"
          autoFocus={color === h}
          onClick={() => { onColor(h); setChoosing(false); }}
          aria-pressed={color === h}
          aria-label={`${t('mic.color')} ${i + 1}`}
          className="group flex-1 min-w-0 h-7 px-0.5 flex items-center cursor-pointer"
        >
          <span
            className={`w-full rounded-full transition-[height] ${color === h ? 'h-4 ring-2 ring-white' : 'h-2.5 group-hover:h-4'}`}
            style={{ background: hueToCss(h) }}
          />
        </button>
      ))}
    </div>
  );
  return (
    <div className="space-y-2" data-mic-settings="">
      {name && (
        <div className="flex items-center gap-1.5">
          <input
            ref={field}
            value={typed}
            maxLength={NAME_MAX}
            onChange={e => setTyped(e.target.value)}
            onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            aria-label={t('mic.name')}
            aria-invalid={!!problem}
            className="field h-8 px-2.5 text-xs flex-1 min-w-0"
          />
          {me && (
            <button
              type="button"
              aria-pressed={me.on}
              data-mic-me=""
              onClick={() => { wasYou.current = me.on ? singer : null; me.onChange(!me.on); }}
              className={`h-8 px-2.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                me.on ? 'bg-neon-green/20 text-neon-green hover:bg-neon-green/30' : 'bg-white/[0.08] text-white/70 hover:bg-white/[0.14]'
              }`}
            >
              {t('mic.you')}
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-xs leading-snug text-red-400">{error}</p>}
      {state?.phase === 'starting' && <p className="text-xs text-neon-cyan">{t('mic.starting')}</p>}

      {choosing ? <div className="flex items-center h-8">{choices}</div> : (
        <div role="group" aria-label={t('party.whichPart')} className="flex items-center gap-1" data-mic-part="">
          {dot}
          {options.map(({ key, text, name: sungBy, on, press }) => (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              title={sungBy ? `${text} · ${sungBy}` : undefined}
              onClick={press}
              className={`flex-1 min-w-0 min-h-8 py-0.5 rounded-lg text-[10px] leading-[1.15] font-semibold cursor-pointer transition-colors ${
                on ? 'fill-hot' : 'bg-white/[0.08] text-white/80 hover:bg-white/[0.14]'
              }`}
            >
              {/* (a word a line: the narrowest tile leaves each button 48 px) */}
              <span className="block w-min mx-auto break-keep">{text}</span>
            </button>
          ))}
        </div>
      )}

      {onDifficulty && (
        <div title={t('mic.difficultyHint', { n: TOLERANCE[difficulty].toLocaleString(i18n.language) })}>
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs">
            <span id={`${id}-level`} className="text-white/70">{t('mic.difficulty')}</span>
            <span aria-hidden="true" data-difficulty-level="" className="text-white font-semibold">{t(`difficulty.${difficulty}`)}</span>
          </div>
          {/* (left to right in every language: easiest to hardest, the track's fill with it) */}
          <div className="flex items-center h-7">
            <input
              type="range" min="0" max={DIFFICULTIES.length - 1} step="1" value={at}
              onChange={e => onDifficulty(DIFFICULTIES[Number(e.target.value)] ?? DEFAULT_DIFFICULTY)}
              dir="ltr"
              aria-labelledby={`${id}-level`}
              aria-valuetext={t(`difficulty.${difficulty}`)}
              data-difficulty-slider=""
              className="range block flex-1 min-w-0"
              style={{ '--v': `${(at / (DIFFICULTIES.length - 1)) * 100}%`, '--accent': 'var(--color-neon-green)' }}
            />
          </div>
        </div>
      )}

      {voice && (
        <div>
          <div className="flex items-center justify-between gap-2" title={t(!voice.on ? 'voices.mineHint' : voice.link ? 'voices.delayNote' : 'voices.mineLocal')}>
            <span id={`${id}-voice`} className="min-w-0 text-xs leading-tight text-white/70">{t('mic.speakers')}</span>
            <button
              type="button"
              role="switch"
              aria-checked={voice.on}
              aria-labelledby={`${id}-voice`}
              aria-describedby={voiceState ? `${id}-voice-state` : undefined}
              data-voice-out=""
              onClick={() => voice.onChange(!voice.on)}
              className="switch"
            />
          </div>
          {voiceState && <p id={`${id}-voice-state`} role={voice.link?.phase === 'failed' ? 'alert' : undefined} data-voice-state={voice.link?.phase} className={`mt-1 text-xs leading-snug ${voiceState[1]}`}>{voiceState[0]}</p>}
        </div>
      )}
    </div>
  );
};

export default MicSettings;
