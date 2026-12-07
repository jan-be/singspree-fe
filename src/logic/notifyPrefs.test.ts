import { describe, expect, test } from 'vitest';
import { NOTIFY_LEVELS, NOTIFY_TOPICS, isNotifyTopic, notifyOf } from './notifyPrefs';
import { newestNotification } from './achievements';

// Every locale, as seasons.test.ts reads them
const locales = import.meta.glob<{ default: Record<string, unknown> }>('../i18n/locales/*.json', { eager: true });
const at = (d: unknown, path: string): unknown => path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), d);

describe('notification settings', () => {
  test('an account from before the settings reads what a new one starts with', () => {
    expect(notifyOf(null)).toEqual({ reports: 'email', news: 'site', achievements: 'site' });
    expect(notifyOf({})).toEqual({ reports: 'email', news: 'site', achievements: 'site' });
    expect(notifyOf({ notify: { reports: 'none', news: 'email' } })).toEqual({ reports: 'none', news: 'email', achievements: 'site' });
    // a value a newer server may send is not shown as a choice made
    expect(notifyOf({ notify: { achievements: 'push' } }).achievements).toBe('site');
  });

  test('nobody starts with news or achievements by e-mail', () => {
    const start = notifyOf(null);
    expect(start.news).not.toBe('email');
    expect(start.achievements).not.toBe('email');
  });

  test('topics are told from other words', () => {
    expect(NOTIFY_TOPICS.every(isNotifyTopic)).toBe(true);
    expect(isNotifyTopic('constructor')).toBe(false);
    expect(isNotifyTopic(undefined)).toBe(false);
  });

  test('the answer to a report counts as the newest thing in the bell when it is', () => {
    expect(newestNotification({ friendRequests: [{ createdAt: '2026-12-01T10:00:00.000Z' }], reports: [{ at: '2026-12-06T22:00:00.000Z' }] })).toBe('2026-12-06T22:00:00.000Z');
    expect(newestNotification({ reports: [] })).toBe(null);
  });

  test('every language names the levels, the topics, what each turns off, and what every achievement takes', () => {
    const en = locales['../i18n/locales/en.json'].default;
    const achievementKeys = Object.keys(at(en, 'achievements.desc') as object);
    expect(Object.keys(locales).length).toBeGreaterThanOrEqual(21);
    for (const [file, mod] of Object.entries(locales)) {
      const d = mod.default;
      const need = [
        'notify.what', 'notify.emailNote', 'notify.noAddress', 'notify.topic.reports', 'notify.topic.news',
        'notifications.reportFixed', 'notifications.reportAnswered',
        'unsubscribe.offTitle', 'unsubscribe.onTitle', 'unsubscribe.turnOn', 'unsubscribe.turnOff', 'unsubscribe.settings', 'unsubscribe.failed', 'unsubscribe.failedTitle', 'unsubscribe.working',
        ...NOTIFY_LEVELS.map(l => `notify.${l}`),
        ...NOTIFY_TOPICS.flatMap(topic => [`notify.hint.${topic}`, `unsubscribe.off.${topic}`, `unsubscribe.on.${topic}`]),
        // shown wherever an achievement is announced (the bell, your score card)
        ...achievementKeys.map(k => `achievements.desc.${k}`),
      ];
      for (const key of need) expect(typeof at(d, key) === 'string' && (at(d, key) as string).trim().length > 0, `${file}: ${key}`).toBe(true);
      for (const key of ['notifications.reportFixed', 'notifications.reportAnswered']) {
        const v = at(d, key) as string;
        expect(v.includes('<name>{{song}}</name>'), `${file}: ${key} keeps the song's place`).toBe(true);
      }
      expect((at(d, 'notify.noAddress') as string).includes('{{account}}'), `${file}: notify.noAddress names the account section`).toBe(true);
    }
  });
});
