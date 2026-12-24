import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** The longest message: two lines on the stage */
const MAX_LENGTH = 90;

export interface StageMessageFormProps {
  /** what is on the stage now, null: nothing */
  shown: string | null;
  onShow: (text: string | null) => void;
  /** a message to start from: who is up next ("Up next: …"), null without a queue */
  suggestion: string | null;
}

/** The host's message on the second screen: written here, on the party page until it is taken down */
export const StageMessageForm = ({ shown, onShow, suggestion }: StageMessageFormProps) => {
  const { t } = useTranslation();
  const [text, setText] = useState(shown ?? '');
  const trimmed = text.trim();
  const offer = suggestion?.slice(0, MAX_LENGTH);
  return (
    <section className="pop p-3.5" aria-label={t('desk.message')} data-stage-message-form="">
      <h2 className="pop-label mb-2.5">{t('desk.message')}</h2>
      <form onSubmit={e => { e.preventDefault(); if (trimmed) onShow(trimmed); }}>
        <input
          type="text"
          value={text}
          maxLength={MAX_LENGTH}
          onChange={e => setText(e.target.value)}
          placeholder={t('desk.messagePlaceholder')}
          aria-label={t('desk.message')}
          className="field w-full h-10 px-3 text-sm"
        />
        {offer && offer !== text && (
          <button type="button" onClick={() => setText(offer)} className="mt-2 block max-w-full truncate text-start text-xs text-white/60 hover:text-white cursor-pointer" data-message-suggestion="">
            + {offer}
          </button>
        )}
        <div className="mt-2.5 flex justify-end gap-2">
          {shown !== null && <button type="button" onClick={() => onShow(null)} className="btn btn-sm btn-ghost" data-message-down="">{t('desk.takeDown')}</button>}
          <button type="submit" disabled={!trimmed || trimmed === shown} className="btn btn-sm btn-primary">{t('desk.show')}</button>
        </div>
      </form>
    </section>
  );
};

/** ...and on the stage: over everything of the party page, the score screen too; clicks go through it */
export const StageMessage = ({ text }: { text: string }) => (
  <div className="absolute inset-x-0 top-16 z-[55] flex justify-center px-4 pointer-events-none">
    <div role="status" data-stage-message="" dir="auto" className="pop max-w-3xl px-6 py-3.5 text-center text-balance break-words text-white font-semibold leading-tight text-[clamp(1.125rem,2.6vw,2.25rem)] animate-slide-up">
      {text}
    </div>
  </div>
);
