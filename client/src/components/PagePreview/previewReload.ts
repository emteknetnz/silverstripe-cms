import { createContext, useContext } from 'react';

// Outside a page screen there is no preview to load again
const PreviewReloadContext = createContext<() => void>(() => undefined);

export const PreviewReloadProvider = PreviewReloadContext.Provider;

/** The call that loads the preview again, for an action that changed the stored draft */
export const useReloadPreview = () => useContext(PreviewReloadContext);
