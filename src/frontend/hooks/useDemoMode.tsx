import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

const STORAGE_KEY = "primer:demo-mode";

interface DemoModeContextValue {
  isDemoMode: boolean;
  toggle: () => void;
  enable: () => void;
  disable: () => void;
}

const DemoModeContext = createContext<DemoModeContextValue>({
  isDemoMode: false,
  toggle: () => {},
  enable: () => {},
  disable: () => {},
});

export function DemoModeProvider({ children }: { children: ReactNode }) {
  const [isDemoMode, setIsDemoMode] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      if (isDemoMode) {
        localStorage.setItem(STORAGE_KEY, "1");
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // localStorage can throw in private mode
    }
  }, [isDemoMode]);

  const toggle = useCallback(() => setIsDemoMode((v) => !v), []);
  const enable = useCallback(() => setIsDemoMode(true), []);
  const disable = useCallback(() => setIsDemoMode(false), []);

  return (
    <DemoModeContext.Provider value={{ isDemoMode, toggle, enable, disable }}>
      {children}
    </DemoModeContext.Provider>
  );
}

export function useDemoMode(): DemoModeContextValue {
  return useContext(DemoModeContext);
}
