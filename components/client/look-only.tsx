"use client";

/** Nothing inside can be pressed. */
export function LookOnly({ children }: { children: React.ReactNode }) {
  const stop = (e: React.SyntheticEvent) => { e.preventDefault(); e.stopPropagation(); };
  return <div onClickCapture={stop} onSubmitCapture={stop}>{children}</div>;
}
