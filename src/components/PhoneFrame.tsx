"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { StatusBar } from "./StatusBar";
import { HomeIndicator } from "./HomeIndicator";
import { Header } from "./Header";
import { Footer } from "./Footer";
import { Intro } from "./Intro";

const noopSubscribe = () => () => {};

function getIntroSeen(): boolean {
  try {
    return sessionStorage.getItem("zeek-intro-seen") !== null;
  } catch {
    // 인앱 브라우저 등 storage 접근 불가 → 인트로 생략
    return true;
  }
}

export function PhoneFrame({ children }: { children: React.ReactNode }) {
  // 서버/hydration 단계에서는 "본 것"으로 취급해 mismatch를 피하고, 이후 클라이언트 값으로 갱신
  const introSeen = useSyncExternalStore(noopSubscribe, getIntroSeen, () => true);
  const [dismissed, setDismissed] = useState(false);
  const showIntro = !introSeen && !dismissed;

  const handleIntroDone = useCallback(() => {
    try {
      sessionStorage.setItem("zeek-intro-seen", "1");
    } catch { /* storage 접근 불가 */ }
    setDismissed(true);
  }, []);

  return (
    <div className="relative w-[390px] h-[844px] flex flex-col rounded-[3rem] bg-white dark:bg-neutral-900 overflow-hidden shadow-2xl ring-[6px] ring-neutral-800">
      {showIntro && <Intro onDone={handleIntroDone} />}
      <StatusBar />
      <div className="phone-scroll flex-1 flex flex-col overflow-y-auto pt-12 pb-4 hide-scrollbar">
        <Header />
        <main className="flex-1">{children}</main>
        <Footer />
      </div>
      <HomeIndicator />
    </div>
  );
}
