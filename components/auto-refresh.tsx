"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Live refresh across devices: re-fetches server data every `intervalMs`
 * (and when the tab regains focus or the connection comes back), so a phone submission shows up on the
 * laptop without a manual reload. The database stays the source of truth.
 */
export function AutoRefresh({ intervalMs = 30_000 }: { intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const id = window.setInterval(tick, intervalMs);
    window.addEventListener("focus", tick);
    window.addEventListener("online", tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", tick);
      window.removeEventListener("online", tick);
    };
  }, [router, intervalMs]);
  return null;
}
