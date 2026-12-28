"use client";

import { useCallback, useEffect, useState } from "react";

export type TerminalTheme = "light" | "dark";

const THEME_KEY = "bullcase-theme-premium";

/** Runs before first paint (see the root layout) so a saved dark theme never flashes white. */
export const THEME_BOOT_SCRIPT = `try{document.documentElement.dataset.theme=localStorage.getItem("${THEME_KEY}")==="dark"?"dark":"light"}catch(e){}`;

export function readSavedTheme(getStorage: () => Pick<Storage, "getItem"> = () => window.localStorage): TerminalTheme {
  try {
    return getStorage().getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function persistTheme(theme: TerminalTheme, getStorage: () => Pick<Storage, "setItem"> = () => window.localStorage): void {
  try {
    getStorage().setItem(THEME_KEY, theme);
  } catch {
    // A device preference must not prevent using the current session.
  }
}

export function useTerminalTheme() {
  const [theme, setTheme] = useState<TerminalTheme>("light");

  useEffect(() => {
    setTheme(readSavedTheme());
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next = current === "dark" ? "light" : "dark";
      persistTheme(next);
      document.documentElement.dataset.theme = next;
      return next;
    });
  }, []);

  return { theme, toggleTheme };
}
