import React from "react";

/**
 * Shared feature icons so the same glyph marks a feature everywhere:
 * song card badges, entry page filter pills, the in-song duet toggle and
 * the volume controls. All draw with `currentColor`, so wrap them in an
 * element that sets the text colour.
 */

/** What every icon takes: its size in px, its line width and a class (which sets its colour). */
export interface IconProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
}

const base: React.SVGProps<SVGSVGElement> = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
};

/** Two-people icon — duet songs. */
export const DuetIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

/** A letter of one alphabet and one of another — the lyrics' translation. */
export const TranslateIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="m5 8 6 6" />
    <path d="m4 14 6-6 2-3" />
    <path d="M2 5h12" />
    <path d="M7 2h1" />
    <path d="m22 22-5-10-5 10" />
    <path d="M14 18h6" />
  </svg>
);

/** Music note — the instrumental track. */
export const NoteIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M9 18V5l12-3v13" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="18" cy="15" r="3" />
  </svg>
);

/** Microphone — the vocal track. */
export const MicIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" y1="19" x2="12" y2="23" />
  </svg>
);

/** Microphone, crossed out — vocals muted. */
export const MicOffIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <line x1="1" y1="1" x2="23" y2="23" />
    <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
    <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
    <line x1="12" y1="19" x2="12" y2="23" />
  </svg>
);

/** Speaker whose waves follow `level` (0–100); crossed out at 0. */
export interface SpeakerIconProps extends IconProps {
  /** The volume, 0–100. */
  level?: number;
}

export const SpeakerIcon = ({ level = 100, size = 14, strokeWidth = 2, className }: SpeakerIconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    {level <= 0 ? (
      <>
        <line x1="23" y1="9" x2="17" y2="15" />
        <line x1="17" y1="9" x2="23" y2="15" />
      </>
    ) : (
      <>
        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
        {level > 50 && <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />}
      </>
    )}
  </svg>
);

/** Two sparkles, filled — the AI (its charts, and the offer to make one). */
export const SparklesIcon = ({ size = 18, className }: Omit<IconProps, "strokeWidth">) => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M10 2.5l1.9 5.6 5.6 1.9-5.6 1.9L10 17.5l-1.9-5.6L2.5 10l5.6-1.9z" />
    <path d="M18.5 13l.95 2.55L22 16.5l-2.55.95L18.5 20l-.95-2.55L15 16.5l2.55-.95z" opacity="0.8" />
  </svg>
);

/** Box with an arrow leaving it — open in a window of its own. */
export const PopOutIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    <polyline points="15 3 21 3 21 9" />
    <line x1="10" y1="14" x2="21" y2="3" />
  </svg>
);

/** Box with an arrow coming into it — back into the main window. */
export const PopInIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    <polyline points="10 8 10 14 16 14" />
    <line x1="21" y1="3" x2="10" y2="14" />
  </svg>
);

/** Padlock — stats kept private (profile, friends list, privacy setting); a party closed to new people (its QR code). */
export const LockIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

/** Globe — stats everyone can see (privacy setting). */
export const GlobeIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18" />
    <path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z" />
  </svg>
);

/** Party popper — joining a party. */
export const PartyIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M5.8 11.3 2 22l10.7-3.79" />
    <path d="M4 3h.01" />
    <path d="M22 8h.01" />
    <path d="M15 2h.01" />
    <path d="M22 20h.01" />
    <path d="m22 2-2.24.75a2.9 2.9 0 0 0-1.96 3.12c.1.86-.57 1.63-1.45 1.63h-.38c-.86 0-1.6.6-1.76 1.44L14 10" />
    <path d="m22 13-.82-.33c-.86-.34-1.82.2-1.98 1.11c-.11.7-.72 1.22-1.43 1.22H17" />
    <path d="m11 2 .33.82c.34.86-.2 1.82-1.11 1.98C9.52 4.9 9 5.52 9 6.23V7" />
    <path d="M11 13c1.93 1.93 2.83 4.17 2 5-.83.83-3.07-.07-5-2-1.93-1.93-2.83-4.17-2-5 .83-.83 3.07.07 5 2Z" />
  </svg>
);

/** Lines with a note — playlists. */
export const PlaylistIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M3 6h12" />
    <path d="M3 12h9" />
    <path d="M3 18h7" />
    <path d="M17 18V8l4-1" />
    <circle cx="15" cy="18" r="2" />
  </svg>
);

/** An arrow up to a line — move to the top of a list (the queue: plays next). */
export const ToTopIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M5 4h14" />
    <path d="M12 20V9" />
    <path d="m7 13 5-5 5 5" />
  </svg>
);

/** An arrow down to a line — move to the bottom of a list. */
export const ToBottomIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M5 20h14" />
    <path d="M12 4v11" />
    <path d="m7 11 5 5 5-5" />
  </svg>
);

/** An arrow turning back — undo taking something (your name comes off a song in the queue). */
export const GiveBackIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </svg>
);

/** A thumb, up or (`down`) down: a vote on a song or a comment; `filled` once it is yours. */
export const ThumbIcon = ({ size = 16, down = false, filled = false, className = '' }: IconProps & { down?: boolean; filled?: boolean }) => (
  <svg
    width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9"
    strokeLinecap="round" strokeLinejoin="round" className={`${down ? '-scale-y-100' : ''} ${className}`} aria-hidden="true"
  >
    <path d="M7 10.5v10.5H4.500a1.500 1.500 0 0 1-1.500-1.500v-7.500a1.500 1.500 0 0 1 1.500-1.500z" />
    <path d="M7 10.500l3.600-7.200a2.700 2.700 0 0 1 3.100 3.300L13 10h5.400a2 2 0 0 1 1.950 2.450l-1.500 6.500A2.600 2.600 0 0 1 16.300 21H7" />
  </svg>
);

/** A circle struck through: block someone. */
export const BlockIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M6 18 18 6" />
  </svg>
);

/** Three dots: what else can be done with this (a comment's menu). */
export const MoreIcon = ({ size = 16, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
  </svg>
);

/** Flag: report something to the moderators (a comment, a profile picture). */
export const FlagIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M5 21V4" />
    <path d="M5 4.5c5-2.500 8 2.500 14 0v9c-6 2.500-9-2.500-14 0" />
  </svg>
);

/** Bell: what shows up on the site (notification settings). */
export const BellIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </svg>
);

/** Bell with a line through it: nothing at all (notification settings). */
export const BellOffIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <path d="M8.7 3a6 6 0 0 1 9.3 5c0 2.6.4 4.5 1 5.9" />
    <path d="M17 17H3s3-2 3-9a4.7 4.7 0 0 1 .3-1.7" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    <path d="M3 3l18 18" />
  </svg>
);

/** Envelope: by e-mail (notification settings). */
export const MailIcon = ({ size = 14, strokeWidth = 2, className }: IconProps) => (
  <svg width={size} height={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...base}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M3 7l9 6 9-6" />
  </svg>
);
