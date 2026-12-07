/**
 * What you want to hear from us, and how (backend notifyPrefs.ts): each
 * topic is 'none' (nothing), 'site' (the bell next to your picture) or
 * 'email' (the bell, and an e-mail). Your choices come with /auth/me as
 * `notify` and are changed with PATCH /auth/me { notify: { reports: 'site' } }.
 * Every e-mail of a topic carries a link that turns that topic's e-mails off
 * (UnsubscribePage).
 */

/** A topic with a setting of its own */
export type NotifyTopic = 'reports' | 'news' | 'achievements';
/** How much of a topic: nothing, the bell, or the bell and an e-mail */
export type NotifyLevel = 'none' | 'site' | 'email';
/** Each topic's setting, as /auth/me sends them in `notify` */
export type NotifySettings = Record<NotifyTopic, NotifyLevel>;

export const NOTIFY_LEVELS: NotifyLevel[] = ['none', 'site', 'email'];

/** What a new account starts with: answers to your own reports reach your inbox, the rest stays in the bell */
const INITIAL: NotifySettings = { reports: 'email', news: 'site', achievements: 'site' };

/** The topics in the order the settings list them */
export const NOTIFY_TOPICS: NotifyTopic[] = ['reports', 'achievements', 'news'];

const isLevel = (v: unknown): v is NotifyLevel => NOTIFY_LEVELS.some(l => l === v);

/** A topic a link or a server names is one this page knows */
export const isNotifyTopic = (v: unknown): v is NotifyTopic => NOTIFY_TOPICS.some(t => t === v);

/**
 * The signed-in user's settings (authApi Me, or anything shaped like it): a topic a server from before the
 * settings did not send, or a value this page does not know, reads as what a new account starts with.
 */
export function notifyOf(user: { notify?: Partial<Record<NotifyTopic, string>> | null } | null | undefined): NotifySettings {
  const sent = user?.notify ?? {};
  const setting = (topic: NotifyTopic) => (isLevel(sent[topic]) ? sent[topic] : INITIAL[topic]);
  return { reports: setting('reports'), news: setting('news'), achievements: setting('achievements') };
}
