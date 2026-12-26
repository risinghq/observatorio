import { useSyncExternalStore } from "react";

export type Theme = "auto" | "light" | "dark";

const KEY = "tema";
const changed = new Set<() => void>();
const system = window.matchMedia("(prefers-color-scheme: dark)");

const chosen = (): Theme => {
  const theme = document.documentElement.dataset.theme;
  return theme === "light" || theme === "dark" ? theme : "auto";
};

const onScreen = (): "light" | "dark" => {
  const theme = chosen();
  if (theme !== "auto") return theme;
  return system.matches ? "dark" : "light";
};

function show(theme: Theme): void {
  if (theme === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

/** Runs before the first render, so the page never flashes the other theme. */
export function applySavedTheme(): void {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") show(saved);
  } catch {
    // Without storage the system's theme stands.
  }
}

export function chooseTheme(theme: Theme): void {
  show(theme);
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // The choice holds until the page is closed.
  }
  for (const tell of changed) tell();
}

function subscribe(tell: () => void): () => void {
  changed.add(tell);
  system.addEventListener("change", tell);
  return () => {
    changed.delete(tell);
    system.removeEventListener("change", tell);
  };
}

export const useTheme = (): Theme => useSyncExternalStore(subscribe, chosen);

/** The theme in view, for what cannot read a CSS token by itself. */
export const useThemeOnScreen = () => useSyncExternalStore(subscribe, onScreen);
