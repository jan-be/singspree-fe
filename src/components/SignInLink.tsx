import React from 'react';
import { useLocation } from 'react-router-dom';
import { useOpenSignIn } from '../logic/signIn';

/**
 * "Sign in", wherever it stands: opens the popup over the page it is on, which
 * stays as it is (a party goes on underneath). In a window of its own (the
 * second screen) it opens a tab, as the popup would come up in the other window.
 */
const SignInLink = ({ className, children }: { className?: string; children: React.ReactNode }) => {
  const { pathname, search } = useLocation();
  const open = useOpenSignIn();
  const onClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // (a new tab, as asked: the popup is over the home page there)
    const link = e.currentTarget;
    if (link.ownerDocument !== document) {
      link.href = '/login';
      link.target = '_blank';
      return;
    }
    e.preventDefault();
    open();
  };
  return <a href={`/login?next=${encodeURIComponent(pathname + search)}`} rel="noopener" onClick={onClick} className={className}>{children}</a>;
};

export default SignInLink;
