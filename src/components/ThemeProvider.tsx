"use client";

import { createContext, useContext, useEffect, useSyncExternalStore } from "react";

type Theme = "light" | "dark";

const ThemeContext = createContext<{ theme: Theme; toggle: () => void }>({
  theme: "light",
  toggle: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

const STORAGE_KEY = "zeek-theme";
const listeners = new Set<() => void>();
// storage 접근이 막힌 환경(인앱 브라우저 등)에서도 토글이 동작하도록 메모리에 보관
let memoryTheme: Theme | null = null;

function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getTheme(): Theme {
  if (memoryTheme) return memoryTheme;
  try {
    return localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function saveTheme(next: Theme) {
  memoryTheme = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch { /* storage 접근 불가 */ }
  listeners.forEach((listener) => listener());
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // 서버/hydration 단계에서는 light, 이후 저장된 값으로 갱신
  const theme = useSyncExternalStore<Theme>(subscribe, getTheme, () => "light");

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const toggle = () => saveTheme(theme === "light" ? "dark" : "light");

  return (
    <ThemeContext.Provider value={{ theme, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
}
