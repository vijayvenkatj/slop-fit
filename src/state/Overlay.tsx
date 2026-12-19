import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

interface OverlayContextValue {
  sheetOpen: boolean;
  setSheetOpen: (open: boolean) => void;
}

const OverlayContext = createContext<OverlayContextValue>({
  sheetOpen: false,
  setSheetOpen: () => {},
});

export function useOverlay() {
  return useContext(OverlayContext);
}

/** Lets a modal sheet screen hide the screen underneath from accessibility focus. */
export function OverlayProvider({ children }: { children: React.ReactNode }) {
  const [sheetOpen, setSheetOpenState] = useState(false);
  const setSheetOpen = useCallback((open: boolean) => setSheetOpenState(open), []);
  const value = useMemo(() => ({ sheetOpen, setSheetOpen }), [sheetOpen, setSheetOpen]);
  return <OverlayContext.Provider value={value}>{children}</OverlayContext.Provider>;
}
