import { useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { likesAfter, nextVote, type Vote, type Votes } from './songSocial';

/**
 * The two thumbs of a song or a comment. A press shows at once (`change` updates the numbers on the page), then as
 * the server counted it (`send`), or is undone when that failed. Signed out it asks to sign in instead (`askSignIn`).
 */
export function useVote(now: Votes | null, change: (update: (v: Votes) => Votes) => void, send: (vote: Vote) => Promise<Votes>) {
  const { user } = useAuth();
  const [askSignIn, setAskSignIn] = useState(false);
  const busy = useRef(false);
  useEffect(() => { if (user) setAskSignIn(false); }, [user]);

  const cast = async (pressed: 'up' | 'down') => {
    if (!user) { setAskSignIn(a => !a); return; }
    if (!now || busy.current) return;
    busy.current = true;
    const before = now.vote;
    const after = nextVote(before, pressed);
    const move = (from: Vote, to: Vote) => change(v => ({ vote: to, likes: likesAfter(v.likes, from, to) }));
    move(before, after);
    try {
      const counted = await send(after);
      change(() => counted);
    } catch {
      move(after, before);
    } finally {
      busy.current = false;
    }
  };
  return { cast, askSignIn };
}
