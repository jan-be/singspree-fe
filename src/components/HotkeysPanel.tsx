import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { DEFAULT_HOTKEYS, hasKeyboard, hotkeyLabel, hotkeyOf, isDefault, storeHotkeys, useHotkeyList, withHotkey, type HotkeyAction } from "../logic/hotkeys";
import { hasVideoKeys, takenByHotkey } from "../logic/videoKeys";
import { fullscreenSupported } from "../logic/fullscreen";
import { Chevron } from "./HighwayViewPicker";

/** The rows: what is turned down and up has two keys, the rest one */
const ROWS: { label: string; actions: [down: HotkeyAction, up: HotkeyAction] | [HotkeyAction] }[] = [
  { label: "bottom.speed", actions: ["speedDown", "speedUp"] },
  { label: "bottom.key", actions: ["keyDown", "keyUp"] },
  { label: "volume.vocals", actions: ["vocalsDown", "vocalsUp"] },
  { label: "volume.instrumental", actions: ["musicDown", "musicUp"] },
  { label: "hotkeys.autoSkip", actions: ["skip"] },
  { label: "voices.mine", actions: ["myVoice"] },
  { label: "voices.partySwitch", actions: ["voices"] },
];

/** The video's own keys (logic/videoKeys.ts), which stay as they are. `song`: only for who may pause and seek */
const VIDEO_ROWS: { label: string; keys: string[]; song?: boolean; fullscreen?: boolean }[] = [
  { label: "hotkeys.playPause", keys: ["Space", "K"], song: true },
  { label: "hotkeys.seek10", keys: ["J", "L"], song: true },
  { label: "hotkeys.seek5", keys: ["←", "→"], song: true },
  { label: "hotkeys.toStart", keys: ["Home"], song: true },
  { label: "volume.title", keys: ["↓", "↑"] },
  { label: "hotkeys.mute", keys: ["M"] },
  { label: "hotkeys.fullscreen", keys: ["F"], fullscreen: true },
  { label: "watch.wide", keys: ["T"] },
];

const KeyboardIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2" y="5" width="20" height="14" rx="2.5" />
    <path d="M6.5 9.5h.01M10.2 9.5h.01M13.8 9.5h.01M17.5 9.5h.01M8 14.5h8" />
  </svg>
);

/** The settings menu's row that opens the page, where there is a keyboard */
export const HotkeysRow = ({ onOpen }: { onOpen: () => void }) => {
  const { t } = useTranslation();
  const [shown] = useState(hasKeyboard);
  if (!shown) return null;
  return (
    <button type="button" onClick={onOpen} aria-haspopup="true" data-hotkeys-open="" className="menu-item">
      <KeyboardIcon />
      <span className="flex-1">{t("hotkeys.title")}</span>
      <Chevron />
    </button>
  );
};

/**
 * The settings menu's page of hotkeys (logic/hotkeys.ts): a click on an
 * action's key waits for the next one pressed. `actions`: what this person can
 * do in the party (a guest turns their own sound, not the song). Under them
 * the video's keys, to look up; one that a hotkey took is left out.
 */
const HotkeysPanel = ({ onBack, actions, controlsSong }: { onBack: () => void; actions: ReadonlySet<HotkeyAction>; controlsSong: boolean }) => {
  const { t } = useTranslation();
  const keys = useHotkeyList();
  const [asking, setAsking] = useState<HotkeyAction | null>(null);

  // Ahead of everything else on the page: the key pressed now is an answer, whatever it does otherwise
  useEffect(() => {
    if (!asking) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Tab") { setAsking(null); return; }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      const plain = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;
      if (e.code === "Escape") { setAsking(null); return; }
      if (plain && (e.code === "Backspace" || e.code === "Delete")) {
        storeHotkeys(withHotkey(keys, asking, null));
        setAsking(null);
        return;
      }
      const key = hotkeyOf(e);
      if (!key) return; // (Ctrl held down, on the way to Ctrl+J)
      storeHotkeys(withHotkey(keys, asking, key));
      setAsking(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [asking, keys]);

  const keyButton = (action: HotkeyAction, name: string) => {
    const key = keys[action];
    const waits = asking === action;
    return (
      <button
        key={action}
        type="button"
        onClick={() => setAsking(waits ? null : action)}
        aria-label={`${name}: ${waits ? t("hotkeys.press") : key ? hotkeyLabel(key) : t("hotkeys.none")}`}
        data-hotkey={action}
        className={`h-8 w-[5.25rem] flex-shrink-0 rounded-lg px-1 font-semibold truncate cursor-pointer transition-colors ring-1 ring-inset ${key && hotkeyLabel(key).length > 10 ? "text-[10px]" : "text-xs"} ${
          waits ? "bg-[#ff5cd6]/20 ring-[#ff5cd6] text-white animate-pulse" : key ? "bg-white/[0.12] ring-white/20 text-white hover:bg-white/[0.18]" : "bg-white/[0.04] ring-white/10 text-white/35 hover:bg-white/10 hover:text-white/70"
        }`}
        title={key ? hotkeyLabel(key) : undefined}
      >
        {waits ? "…" : key ? hotkeyLabel(key) : "+"}
      </button>
    );
  };

  const rows = ROWS.filter(row => row.actions.every(a => actions.has(a)));
  const videoRows = !hasVideoKeys() ? [] : VIDEO_ROWS
    .filter(row => (!row.song || controlsSong) && (!row.fullscreen || fullscreenSupported()))
    .map(row => ({ ...row, keys: row.keys.filter(k => !takenByHotkey(keys, k)) }))
    .filter(row => row.keys.length > 0);
  const any = rows.some(row => row.actions.some(a => keys[a]));
  return (
    <div data-hotkeys="">
      <button type="button" onClick={onBack} className="menu-item">
        <Chevron back />
        {t("hotkeys.title")}
      </button>
      <p role="status" className="px-3 pb-2 text-xs text-white/50 leading-snug">{t(asking ? "hotkeys.pressHint" : "hotkeys.hint")}</p>
      <ul className="px-3 pb-1.5 space-y-1.5">
        {rows.map(({ label, actions: [first, second] }) => {
          const name = t(label);
          return (
            <li key={label} className="flex items-center gap-1.5 text-sm text-white/85">
              <span className="flex-1 min-w-0 leading-tight">{name}</span>
              {second ? (
                <>
                  <span aria-hidden="true" className="text-white/45 text-xs">−</span>
                  {keyButton(first, `${name} −`)}
                  <span aria-hidden="true" className="text-white/45 text-xs">+</span>
                  {keyButton(second, `${name} +`)}
                </>
              ) : keyButton(first, name)}
            </li>
          );
        })}
      </ul>
      {(any || !isDefault(keys)) && (
        <div className="flex flex-wrap gap-1.5 px-3 pt-1 pb-2">
          {!isDefault(keys) && (
            <button type="button" onClick={() => { setAsking(null); storeHotkeys(DEFAULT_HOTKEYS); }} className="btn btn-sm btn-ghost h-8 px-3 text-[13px]" data-hotkeys-reset="">{t("hotkeys.reset")}</button>
          )}
          {any && (
            <button type="button" onClick={() => { setAsking(null); storeHotkeys({}); }} className="btn btn-sm btn-ghost h-8 px-3 text-[13px]" data-hotkeys-clear="">{t("hotkeys.clear")}</button>
          )}
        </div>
      )}
      {videoRows.length > 0 && (
        <ul className="mx-3 mt-1 mb-2 pt-2.5 border-t border-white/10 space-y-1.5" data-video-keys="">
          {videoRows.map(({ label, keys: own }) => (
            <li key={label} className="flex items-center gap-1.5 text-sm text-white/85">
              <span className="flex-1 min-w-0 leading-tight">{t(label)}</span>
              {own.map(k => (
                <kbd key={k} className="h-6 min-w-6 px-1.5 inline-grid place-items-center rounded-md bg-white/[0.06] font-sans text-xs font-semibold text-white/70">{k === "Space" ? t("hotkeys.space") : k}</kbd>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default HotkeysPanel;
