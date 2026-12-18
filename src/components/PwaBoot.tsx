"use client";

import { useEffect } from "react";

/** Registers the static-asset service worker; dynamic panel pages stay online-only. */
export default function PwaBoot() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => { /* optional */ });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);
  return null;
}
