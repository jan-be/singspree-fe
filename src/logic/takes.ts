import { apiUrl } from '../GlobalConsts';
import { ApiError, answer, call, request, type Me } from './authApi';
import type { MelodyNote } from './shareImage';

/**
 * Takes: the recordings of your singing you keep (backend takes.ts,
 * routes/takes.ts). "Save recordings", on unless turned off, decides whether
 * your singing is recorded at all: off, no audio is recorded or uploaded. (The
 * pitch the scoring runs on goes to the server either way, which keeps it with
 * the score: backend playSamples.ts.) It is the account's setting, wherever it
 * sings (SettingsPage; the server keeps nothing it is sent against it). A guest
 * has no account: theirs is this browser's, a switch in the microphone panel.
 * On, each song you sing is uploaded with your guest id or account and the play
 * it belongs to, so your profile can play it back over the song's backing track,
 * and the score screen can make a short video of it to share.
 */
const KEY = 'singspree_save_recordings';

/** This browser's own switch: a guest's, and what the account signed in here last had (AuthContext), known before /auth/me answers */
export const loadSaveRecordings = () => {
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
};
export const storeSaveRecordings = (on: boolean) => {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* the switch still holds for this page */ }
};

/** Whether the singer's songs are recorded: as the account says, for a guest (and an account that never chose) as this browser does */
export const savesRecordings = (user: Pick<Me, 'saveRecordings'> | null, browser = loadSaveRecordings()): boolean => user?.saveRecordings ?? browser;

/** Tells when this browser's switch changes in another tab (the settings, beside a party: AuthContext); returns how to stop */
export const watchSaveRecordings = (onChange: (on: boolean) => void) => {
  const listen = (e: StorageEvent) => { if (e.key === KEY || e.key === null) onChange(loadSaveRecordings()); };
  window.addEventListener('storage', listen);
  return () => window.removeEventListener('storage', listen);
};

/**
 * A take over the song's karaoke stem, for an <audio> element: your own, or
 * one its owner lets you hear. `mix`: the way of mixing the profile listed
 * it with; under it the browser keeps the take a week (a new way of mixing
 * is a new address).
 */
const takeAudioPath = (id: string, mix?: number) => `/takes/${encodeURIComponent(id)}/audio${mix != null ? `?v=${encodeURIComponent(mix)}` : ''}`;
export const takeAudioUrl = (id: string, mix?: number) => `${apiUrl}${takeAudioPath(id, mix)}`;

/** A note of a play's melody outline for its share card (backend cardMelody.ts): start, end and pitch, all 0..1 */
export type CardMelodyNote = MelodyNote;

/** A take's audio as a Blob (for sharing it): what takeAudioUrl plays, from the browser's cache when it has it */
export async function takeAudioBlob(id: string, mix?: number) {
  const r = await request('GET', takeAudioPath(id, mix));
  if (!r.ok) await answer(r); // throws the server's reason
  return r.blob();
}

/** The melody outline of one of your saved plays, for its share card (null when the chart has none) */
export const scoreMelody = async (scoreId: string) => (await call<{ melody?: CardMelodyNote[] | null }>('GET', `/me/scores/${encodeURIComponent(scoreId)}/melody`)).melody ?? null;

/** Delete one of your takes from the server */
export const deleteTake = (id: string) => call('DELETE', `/me/takes/${encodeURIComponent(id)}`);
/** Delete every take of yours; resolves to how many there were */
export const deleteAllTakes = async () => (await call<{ deleted?: number }>('DELETE', '/me/takes')).deleted ?? 0;

/**
 * The share video of a take: about 15 seconds of its best moment over the
 * backing track, with the score card as its picture. `token` is what the
 * upload answered (the score screen, also as a guest); without it the
 * signed-in owner asks (the profile). The card comes from
 * useShareCardDrawer.drawVideo: `image` (a JPEG Blob) and, when it could
 * draw them, the animation's `overlay` and `count` (PNG Blobs) and `layout`;
 * with the image alone the video shows it still. `camera` (influencer mode,
 * logic/cameraClip.ts segmentFile): the singer filmed in that moment, an FLV
 * Blob and the song second its first frame shows; the server deletes it
 * once the video is made, and puts the song's video behind the card (whose
 * `image` is then a PNG on transparency). Resolves to an MP4 Blob.
 */
export async function makeShareVideo({ recordingId, token, image, overlay, count, layout, camera }: {
  recordingId: string; token?: string | null; image: Blob; overlay?: Blob | null; count?: Blob | null; layout?: object | null;
  camera?: { blob: Blob; start: number } | null;
}) {
  const form = new FormData();
  if (token) form.append('token', token);
  form.append('image', image, image.type === 'image/png' ? 'card.png' : 'card.jpg');
  if (overlay && layout) {
    form.append('overlay', overlay, 'result.png');
    if (count) form.append('count', count, 'count.png');
    form.append('layout', JSON.stringify(layout));
    if (camera) {
      form.append('camera', camera.blob, 'camera.flv');
      form.append('cameraStart', String(camera.start));
    }
  }
  const r = await request('POST', `/takes/${encodeURIComponent(recordingId)}/clip`, { body: form });
  if (!r.ok) await answer(r); // throws the server's reason
  return r.blob();
}

/**
 * The song seconds a take's share video shows ({ start, end }), or null when
 * it has none: influencer mode's camera keeps those (logic/cameraClip.ts).
 * `token` as for makeShareVideo.
 */
export async function takeMoment(recordingId: string, token: string | null) {
  try {
    const { start, end } = await call<{ start?: number; end?: number }>('POST', `/takes/${encodeURIComponent(recordingId)}/moment`, token ? { token } : {});
    return start != null && end != null ? { start, end } : null;
  } catch (e) {
    if (e instanceof ApiError && e.status === 422) return null;
    throw e;
  }
}
