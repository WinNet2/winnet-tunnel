"use client";

import { useEffect } from "react";

/** Registers the static-asset service worker; dynamic panel pages stay online-only. */
export default function PwaBoot() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    const onController = () => {
      // A new worker (new build) took over: reload once so old chunks are not
      // mixed with the new deployment. Skip this on the very first install.
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onController);
    const register = () => {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => { /* optional */ });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => {
      window.removeEventListener("load", register);
      navigator.serviceWorker.removeEventListener("controllerchange", onController);
    };
  }, []);
  return null;
}
