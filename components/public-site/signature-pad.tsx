"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { cn } from "@/lib/utils";

export type SignaturePadHandle = {
  /** PNG of the signature, or null when nothing has been drawn. */
  toBlob: () => Promise<Blob | null>;
  clear: () => void;
};

/**
 * Draw-to-sign pad (mouse, pen or touch). Always drawn in dark ink on white so the
 * stored PNG reads the same in the dashboard regardless of the site theme.
 */
export const SignaturePad = forwardRef<SignaturePadHandle, { onChange?: (signed: boolean) => void; invalid?: boolean; labelledBy?: string }>(
  function SignaturePad({ onChange, invalid, labelledBy }, ref) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const drawing = useRef(false);
    const signed = useRef(false);

    useEffect(() => {
      const c = canvas.current!;
      const fit = () => {
        const ratio = window.devicePixelRatio || 1;
        const { width, height } = c.getBoundingClientRect();
        c.width = Math.round(width * ratio);
        c.height = Math.round(height * ratio);
        const ctx = c.getContext("2d")!;
        ctx.scale(ratio, ratio);
        ctx.lineWidth = 2.2;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "#0f1b3d";
        signed.current = false;
        onChange?.(false);
      };
      fit();
      // Resizing a canvas wipes it, so only refit when the width actually changes.
      let lastWidth = c.getBoundingClientRect().width;
      const ro = new ResizeObserver(() => {
        const w = c.getBoundingClientRect().width;
        if (Math.abs(w - lastWidth) > 1) {
          lastWidth = w;
          fit();
        }
      });
      ro.observe(c);
      return () => ro.disconnect();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useImperativeHandle(ref, () => ({
      clear() {
        const c = canvas.current!;
        c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
        signed.current = false;
        onChange?.(false);
      },
      toBlob() {
        const c = canvas.current!;
        if (!signed.current) return Promise.resolve(null);
        // Flatten onto white so the PNG isn't transparent.
        const out = document.createElement("canvas");
        out.width = c.width;
        out.height = c.height;
        const ctx = out.getContext("2d")!;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, out.width, out.height);
        ctx.drawImage(c, 0, 0);
        return new Promise((resolve) => out.toBlob((b) => resolve(b), "image/png"));
      },
    }));

    const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };

    return (
      <canvas
        ref={canvas}
        role="img"
        aria-labelledby={labelledBy}
        className={cn("h-36 w-full touch-none cursor-crosshair rounded-lg border bg-white", invalid && "border-destructive/60")}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          const ctx = e.currentTarget.getContext("2d")!;
          const [x, y] = point(e);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + 0.1, y + 0.1);
          ctx.stroke();
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = e.currentTarget.getContext("2d")!;
          const [x, y] = point(e);
          ctx.lineTo(x, y);
          ctx.stroke();
          if (!signed.current) {
            signed.current = true;
            onChange?.(true);
          }
        }}
        onPointerUp={() => {
          drawing.current = false;
        }}
        onPointerCancel={() => {
          drawing.current = false;
        }}
      />
    );
  },
);
