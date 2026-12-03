"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { postForm } from "./upload-dialog";

const API = "/api/client/photo";
const TYPES = "image/jpeg,image/png,image/webp";

/** A round photo, or the first letters of their name. */
export function ClientPhoto({ src, name, className }: { src: string | null; name: string; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const letters = name.split(/\s+/).filter(Boolean).map((w) => w[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join("").toUpperCase();
  const box = cn("flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-primary/10 font-semibold text-primary", className);
  return src && broken !== src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <span className={box}><img src={src} alt="" loading="lazy" draggable={false} ref={(el) => { if (el?.complete && el.naturalWidth === 0 && el.currentSrc) setBroken(src); }} onError={() => setBroken(src)} className="h-full w-full object-cover" /></span>
  ) : <span className={box} aria-hidden>{letters || "?"}</span>;
}
export const staffPhotoSrc = (accountId: string, v: string | null) => (v ? `/api/admin/client-portal/photo?id=${accountId}&v=${v}` : null);

export function PhotoSection({ name, photo }: { name: string; photo: { ready: boolean; src: string | null } }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ img: HTMLImageElement; url: string } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const close = () => {
    if (picked) URL.revokeObjectURL(picked.url);
    setPicked(null);
  };
  const pick = (f?: File) => {
    if (!f) return;
    setError("");
    setDone("");
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => setPicked({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError("We can't open that photo. Please try a JPG or PNG.");
    };
    img.src = url;
  };
  const remove = async () => {
    setBusy(true);
    setError("");
    const r = await fetch(API, { method: "DELETE" }).catch(() => null);
    if (r?.status === 401) window.location.assign("/login?next=/client/profile");
    setBusy(false);
    setRemoving(false);
    if (!r?.ok) return setError("That didn't work. Please try again.");
    setDone("Photo removed.");
    router.refresh();
  };
  return (
    <section className="sig-dash-card flex flex-wrap items-center gap-5 p-5 sm:p-6">
      <ClientPhoto src={photo.src} name={name} className="h-28 w-28 text-4xl" />
      <div className="min-w-0 flex-1 basis-56 space-y-3">
        <div><h2 className="font-serif text-2xl">Your photo</h2><p className="text-base text-muted-foreground">Only you and your SIG team can see it.</p></div>
        {photo.ready ? (
          <div className="flex flex-wrap gap-2">
            <input ref={input} type="file" accept={TYPES} className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
            <Button className="h-12 text-base" disabled={busy} onClick={() => input.current?.click()}><Camera className="h-5 w-5" aria-hidden /> {photo.src ? "Change photo" : "Add a photo"}</Button>
            {photo.src ? <Button variant="outline" className="h-12 text-base" disabled={busy} onClick={() => { setDone(""); setRemoving(true); }}>Remove</Button> : null}
          </div>
        ) : <p className="text-base text-muted-foreground">Photos are coming soon.</p>}
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        {done ? <p role="status" className="text-base">{done}</p> : null}
      </div>
      {picked ? <Crop img={picked.img} onClose={close} onDone={() => { close(); setDone("Photo saved."); router.refresh(); }} /> : null}
      <Dialog open={removing} onOpenChange={(o) => !busy && setRemoving(o)}>
        <DialogContent className="w-[calc(100%-1.5rem)] max-w-md">
          <DialogHeader className="text-left"><DialogTitle>Remove your photo?</DialogTitle><DialogDescription className="text-base">You can add one again any time.</DialogDescription></DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-11" disabled={busy} onClick={() => setRemoving(false)}>Keep it</Button>
            <Button variant="destructive" className="h-11" disabled={busy} onClick={() => void remove()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Remove</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

const BOX = 240;
const OUT = 640;

/** Drag (or arrow keys) to move, slider to zoom. Saves what's inside the circle. */
export function Crop({ img, onClose, onDone }: { img: HTMLImageElement; onClose: () => void; onDone: () => void }) {
  const [zoom, setZoom] = useState(1);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const drag = useRef<{ x: number; y: number } | null>(null);
  const scale = (BOX / Math.min(img.naturalWidth, img.naturalHeight)) * zoom;
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  // Never show past the photo's edge.
  const keep = (v: number, size: number) => Math.max(-(size - BOX) / 2, Math.min((size - BOX) / 2, v));
  const move = (dx: number, dy: number) => setAt((p) => ({ x: keep(p.x + dx, w), y: keep(p.y + dy, h) }));
  useEffect(() => setAt((p) => ({ x: keep(p.x, w), y: keep(p.y, h) })), [w, h]);
  const left = (BOX - w) / 2 + at.x;
  const top = (BOX - h) / 2 + at.y;
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const c = document.createElement("canvas");
      c.width = c.height = OUT;
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, OUT, OUT);
      g.imageSmoothingQuality = "high";
      const k = OUT / BOX;
      g.drawImage(img, left * k, top * k, w * k, h * k);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.92));
      if (!blob) throw new Error("We can't use that photo. Please try another.");
      await postForm(API, { file: new File([blob], "photo.jpg", { type: "image/jpeg" }) });
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto">
        <DialogHeader className="text-left"><DialogTitle>Place your photo</DialogTitle><DialogDescription className="text-base">Drag to move it. Use the slider to zoom.</DialogDescription></DialogHeader>
        <div
          role="group"
          tabIndex={0}
          aria-label="Photo. Use the arrow keys to move it."
          className="relative mx-auto cursor-grab touch-none overflow-hidden rounded-full bg-muted ring-2 ring-brand-gold/60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring active:cursor-grabbing"
          style={{ width: BOX, height: BOX }}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY }; }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            move(e.clientX - drag.current.x, e.clientY - drag.current.y);
            drag.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
          onKeyDown={(e) => {
            const d = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
            if (!d) return;
            e.preventDefault();
            move(d[0], d[1]);
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img.src} alt="" draggable={false} className="pointer-events-none absolute max-w-none select-none" style={{ width: w, height: h, left, top }} />
        </div>
        <Slider min={1} max={3} step={0.05} value={[zoom]} onValueChange={([z]) => setZoom(z)} aria-label="Zoom" className="mx-auto max-w-60" />
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" className="h-11" disabled={busy} onClick={onClose}>Close</Button>
          <Button className="h-11" disabled={busy} onClick={() => void save()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {busy ? "Saving…" : "Save photo"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
