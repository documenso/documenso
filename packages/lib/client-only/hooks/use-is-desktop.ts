import { useSyncExternalStore } from 'react';

// Kept in px to match Tailwind's `md` (768px). A rem query scales with the browser's default
// font size, so the `md:` classes and this hook would switch layouts at different widths.
const DESKTOP_MEDIA_QUERY = '(min-width: 768px)';

const subscribeToDesktopQuery = (onStoreChange: () => void) => {
  const mediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
  mediaQuery.addEventListener('change', onStoreChange);

  return () => {
    mediaQuery.removeEventListener('change', onStoreChange);
  };
};

const getIsDesktopSnapshot = () => window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
const getIsDesktopServerSnapshot = () => false;

export const useIsDesktop = () =>
  useSyncExternalStore(subscribeToDesktopQuery, getIsDesktopSnapshot, getIsDesktopServerSnapshot);
