/** همگام‌سازی لحظه‌ای بخش‌های مختلف پنل بعد از تغییر لیست آی‌پی‌های تمیز. */
export const CLEAN_IPS_EVENT = "winnet:clean-ips-changed";
const CLEAN_IPS_LS = "winnet:clean-ips-at";

export function broadcastCleanIpsChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CLEAN_IPS_EVENT));
  try {
    localStorage.setItem(CLEAN_IPS_LS, String(Date.now()));
  } catch {
    /* ignore */
  }
}

export function onCleanIpsChanged(cb: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onStorage = (e: StorageEvent) => {
    if (e.key === CLEAN_IPS_LS) cb();
  };
  window.addEventListener(CLEAN_IPS_EVENT, cb);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CLEAN_IPS_EVENT, cb);
    window.removeEventListener("storage", onStorage);
  };
}
