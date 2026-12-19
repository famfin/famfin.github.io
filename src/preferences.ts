import { useCallback, useMemo, useSyncExternalStore } from "react";

export type ThemeMode = "system" | "light" | "dark";

const THEME_KEY = "famfin_theme";
const HIDE_BALANCES_KEY = "famfin_hide_balances";
const BUDGET_ROLLOVER_KEY = "famfin_budget_rollover";
const REMINDER_ENABLED_KEY = "famfin_web_reminders";
const AUTO_BACKUP_KEY = "famfin_auto_backup";

function readPref(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writePref(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* abaikan di mode privat/terbatas */ }
}

export function getThemeMode(): ThemeMode {
  const raw = readPref(THEME_KEY);
  return raw === "light" || raw === "dark" ? raw : "system";
}

export function applyThemeMode(mode: ThemeMode): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (mode === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", mode);
}

export function setThemeMode(mode: ThemeMode): void {
  writePref(THEME_KEY, mode);
  applyThemeMode(mode);
}

export const getHideBalances = (): boolean => readPref(HIDE_BALANCES_KEY) === "1";
export const setHideBalances = (on: boolean): void => writePref(HIDE_BALANCES_KEY, on ? "1" : "0");

export const getBudgetRollover = (): boolean => readPref(BUDGET_ROLLOVER_KEY) === "1";
export const setBudgetRollover = (on: boolean): void => writePref(BUDGET_ROLLOVER_KEY, on ? "1" : "0");

export const getReminderEnabled = (): boolean => readPref(REMINDER_ENABLED_KEY) === "1";
export const setReminderEnabled = (on: boolean): void => writePref(REMINDER_ENABLED_KEY, on ? "1" : "0");

export const getAutoBackupEnabled = (): boolean => readPref(AUTO_BACKUP_KEY) === "1";
export const setAutoBackupEnabled = (on: boolean): void => writePref(AUTO_BACKUP_KEY, on ? "1" : "0");

/** Media query responsif (di jsdom tanpa matchMedia: default false agar menu desktop tetap tunggal). */
export function useMediaQuery(query: string): boolean {
  const mql = useMemo(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(query)
      : null,
  [query]);

  const subscribe = useCallback((onStoreChange: () => void) => {
    if (!mql) return () => {};
    const onChange = () => onStoreChange();
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    }
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, [mql]);

  const getSnapshot = useCallback(() => mql?.matches ?? false, [mql]);
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
