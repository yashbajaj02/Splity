import { useEffect, useSyncExternalStore } from "react";

export type ThemePreference = "light" | "dark" | "system";
const key = "splity-theme";
const event = "splity:theme";

function readPreference(): ThemePreference {
  try {
    const value = localStorage.getItem(key);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(event, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(event, listener);
  };
}

function applyTheme() {
  const preference = readPreference();
  const dark =
    preference === "dark" ||
    (preference === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.classList.toggle("dark", dark);
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = dark ? "#0B0F0C" : "#EFF4EE";
}

export function setThemePreference(value: ThemePreference) {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
  applyTheme();
  window.dispatchEvent(new Event(event));
}

export function useThemePreference() {
  return useSyncExternalStore(subscribe, readPreference, () => "system" as const);
}

export function useThemeSync() {
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    applyTheme();
    media.addEventListener("change", applyTheme);
    window.addEventListener("storage", applyTheme);
    window.addEventListener(event, applyTheme);
    return () => {
      media.removeEventListener("change", applyTheme);
      window.removeEventListener("storage", applyTheme);
      window.removeEventListener(event, applyTheme);
    };
  }, []);
}
