import { createContext, useContext } from 'react';
import { useLocation, useNavigate, type Location } from 'react-router-dom';

/** What the sign-in popup's place in the history keeps: the page it lies over */
export interface SignInState { background?: Location }

/** Whether an address is the sign-in popup's (/register is the same) */
export const isSignInPath = (pathname: string) => /^\/(login|register)\/?$/i.test(pathname);

/**
 * Whether the sign-in popup is open over this page (MyRouter.tsx). The address
 * is the popup's then: a page that rewrites its own, or goes on by itself once
 * someone is signed in, waits until it is closed.
 */
export const SignInOpen = createContext(false);
export const useSignInOpen = () => useContext(SignInOpen);

/**
 * Opens the sign-in popup over the page that is on (components/SignInDialog.tsx).
 * It has a place of its own in the history, so a phone's Back closes it. The
 * page's address is the window's: the party page writes the song on there
 * without the router, whose own is still the first song's.
 */
export function useOpenSignIn() {
  const navigate = useNavigate();
  const location = useLocation();
  return () => {
    const { pathname, search, hash } = window.location;
    const background: Location = { ...location, pathname, search, hash };
    navigate(`/login?next=${encodeURIComponent(pathname + search)}`, { state: { background } satisfies SignInState });
  };
}
