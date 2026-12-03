"use client";

import { useSearchParams } from "next/navigation";
import { useState, useEffect, Suspense } from "react";

function UnsubscribeContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const [result, setResult] = useState<"success" | "error" | null>(null);
  // 토큰이 없으면 요청 없이 바로 오류 상태
  const status = !token ? "error" : (result ?? "loading");

  useEffect(() => {
    if (!token) return;

    fetch("/api/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then((res) => {
        setResult(res.ok ? "success" : "error");
      })
      .catch(() => setResult("error"));
  }, [token]);

  return (
    <div className="px-6 py-6 text-center">
      {status === "loading" && (
        <p className="text-neutral-500 dark:text-neutral-400">Processing...</p>
      )}
      {status === "success" && (
        <>
          <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100">
            구독이 해지되었습니다
          </h1>
          <p className="mt-2 text-neutral-500 dark:text-neutral-400">
            더 이상 이메일을 받지 않습니다.
          </p>
        </>
      )}
      {status === "error" && (
        <>
          <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100">
            오류가 발생했습니다
          </h1>
          <p className="mt-2 text-neutral-500 dark:text-neutral-400">
            유효하지 않은 링크입니다.
          </p>
        </>
      )}
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <Suspense fallback={<div className="py-20 text-center text-neutral-500">Loading...</div>}>
      <UnsubscribeContent />
    </Suspense>
  );
}
