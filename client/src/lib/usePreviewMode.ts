import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

export type PreviewMode = 'edit' | 'split' | 'preview';

const MODE_PARAMETER = 'mode';

const readModeFromUrl = (): PreviewMode => {
  const mode = new URLSearchParams(window.location.search).get(MODE_PARAMETER);
  return mode === 'split' || mode === 'preview' ? mode : 'edit';
};

/** The query of a link to a page screen, so the link opens the same mode */
export const getModeQuery = (mode: PreviewMode): string =>
  mode === 'edit' ? '' : `?${MODE_PARAMETER}=${mode}`;

/** The preview mode, read once from the URL and written back while a page screen shows */
export const usePreviewMode = (hasPageScreen: boolean) => {
  const [mode, setMode] = useState(readModeFromUrl);
  // A navigation brings a URL that may name another mode or none
  const location = useLocation();

  useEffect(() => {
    if (!hasPageScreen) {
      return;
    }
    const url = new URL(window.location.href);
    if (mode === 'edit') {
      url.searchParams.delete(MODE_PARAMETER);
    } else {
      url.searchParams.set(MODE_PARAMETER, mode);
    }
    // Not through the router, whose navigation would ask about unsaved changes
    if (url.href !== window.location.href) {
      window.history.replaceState(window.history.state, '', url.href);
    }
  }, [hasPageScreen, mode, location]);

  return [mode, setMode] as const;
};
