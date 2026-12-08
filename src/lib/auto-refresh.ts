export const refreshIntervalMs = 30_000;

export function startAutoRefresh(refresh: () => Promise<void>) {
  let pending = false;
  let stopped = false;
  const check = async () => {
    if (stopped || pending || document.visibilityState !== "visible" || !navigator.onLine) return;
    pending = true;
    try {
      await refresh();
    } catch {
      // The caller displays errors; a failed attempt must not stop future syncs.
    } finally {
      pending = false;
    }
  };
  const timer = window.setInterval(check, refreshIntervalMs);
  window.addEventListener("online", check);
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    stopped = true;
    window.clearInterval(timer);
    window.removeEventListener("online", check);
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
  };
}
