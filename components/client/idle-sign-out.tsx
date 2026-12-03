"use client";

import { useEffect } from "react";

/** Clears the screen of an unattended computer. The server enforces the same limit on its own. */
export function IdleSignOut({ minutes }: { minutes: number }) {
  useEffect(() => {
    let last = Date.now();
    let leaving = false;
    const check = () => {
      if (leaving || Date.now() - last < minutes * 60_000) return;
      leaving = true;
      const form = document.createElement("form");
      form.method = "post";
      form.action = "/auth/logout";
      document.body.appendChild(form);
      form.submit();
    };
    // Check before counting activity, so waking a sleeping laptop signs out first.
    const touch = () => {
      check();
      last = Date.now();
    };
    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    document.addEventListener("visibilitychange", check);
    const timer = setInterval(check, 20_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, [minutes]);
  return null;
}
