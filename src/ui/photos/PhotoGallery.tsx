// The photos taken in the walkthroughs: a grid of thumbnails, newest first;
// one opens full size over a dark backdrop to look through (arrows, a swipe,
// the keyboard), download, share (where the device can share files) or delete
// (asked twice). "Download all" saves every one. The same gallery is a dialog
// on a computer and a sheet in the phone viewer.

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../icons";
import { deletePhoto, photoFileName, type Photo } from "./store";
import { PanoViewer } from "./PanoViewer";

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

function save(p: Photo) {
  const url = URL.createObjectURL(p.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = photoFileName(p);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const canShareFiles = (p: Photo) => {
  try {
    const nav = navigator as Navigator & { canShare?(d: ShareData): boolean };
    return !!nav.share && !!nav.canShare?.({ files: [new File([p.blob], photoFileName(p), { type: "image/jpeg" })] });
  } catch {
    return false;
  }
};

/** Object URLs for the photos' thumbnails, let go when they change. */
function useUrls(photos: Photo[], pick: (p: Photo) => Blob): Map<string, string> {
  const urls = useMemo(() => new Map(photos.map((p) => [p.id, URL.createObjectURL(pick(p))])), [photos, pick]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}
const thumbOf = (p: Photo) => p.thumb;

export interface PhotoGalleryProps {
  photos: Photo[];
  /** A dialog over the app (computer), or the body of a sheet (phone). */
  variant: "dialog" | "sheet";
  onClose?(): void;
}

export function PhotoGallery({ photos, variant, onClose }: PhotoGalleryProps) {
  const [open, setOpen] = useState<string | null>(null);
  const thumbs = useUrls(photos, thumbOf);
  const at = open ? photos.findIndex((p) => p.id === open) : -1;
  // The open photo deleted (or gone): the next one, or the grid.
  useEffect(() => {
    if (open && at < 0) setOpen(null);
  }, [open, at]);
  useEffect(() => {
    if (variant !== "dialog" || open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [variant, open, onClose]);

  const grid = (
    <div className="pg" data-testid="photo-gallery">
      <div className="pg-bar">
        <span className="pg-count">{photos.length ? `${photos.length} photo${photos.length === 1 ? "" : "s"}` : "No photos yet"}</span>
        {photos.length > 1 && (
          <button
            type="button"
            className="pg-all"
            onClick={() => photos.forEach((p, i) => setTimeout(() => save(p), i * 350))}
            data-testid="photos-download-all"
          >
            <Icon name="download" size={15} /> Download all
          </button>
        )}
        {variant === "dialog" && (
          <button type="button" className="pg-close" onClick={onClose} aria-label="Close" data-testid="photos-close">
            <Icon name="x" size={18} />
          </button>
        )}
      </div>
      {photos.length === 0 ? (
        <p className="pg-empty">
          Take photos in VR (the menu's <b>Camera</b>, then the right trigger) or on a phone's <b>Walk</b> (the shutter button). They are kept in this browser, not in the file.
        </p>
      ) : (
        <ul className="pg-grid">
          {photos.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setOpen(p.id)} title={`${p.caption}\n${when(p.taken)}`} data-testid={`photo-${p.id}`}>
                <img src={thumbs.get(p.id)} alt={`Photo taken ${when(p.taken)}`} loading="lazy" style={{ aspectRatio: `${p.width} / ${p.height}` }} />
                <span className="pg-tag">{p.from === "vr" ? "VR" : "Walk"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {at >= 0 && <PhotoViewer photos={photos} at={at} onAt={(i) => setOpen(photos[i]?.id ?? null)} onClose={() => setOpen(null)} />}
    </div>
  );
  if (variant === "sheet") return grid;
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal pg-dialog" role="dialog" aria-label="Photos">
        {grid}
      </div>
    </div>
  );
}

function PhotoViewer({ photos, at, onAt, onClose }: { photos: Photo[]; at: number; onAt(i: number): void; onClose(): void }) {
  const p = photos[at];
  const [url, setUrl] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(p.blob);
    setUrl(u);
    setConfirm(false);
    setShareNote(null);
    return () => URL.revokeObjectURL(u);
  }, [p]);
  const go = (d: number) => {
    const i = at + d;
    if (i >= 0 && i < photos.length) onAt(i);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  const share = async () => {
    try {
      await navigator.share({ files: [new File([p.blob], photoFileName(p), { type: "image/jpeg" })], title: photoFileName(p) });
    } catch (e) {
      if ((e as Error).name !== "AbortError") setShareNote("Couldn't share it from here: download it instead.");
    }
  };
  return (
    <div
      className="pg-viewer"
      role="dialog"
      aria-label="Photo"
      data-testid="photo-viewer"
      onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
      onPointerUp={(e) => {
        const s = swipe.current;
        swipe.current = null;
        if (!s || e.pointerType === "mouse") return;
        const dx = e.clientX - s.x;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(e.clientY - s.y) * 1.5) go(dx < 0 ? 1 : -1);
      }}
    >
      <div className="pg-viewer-top">
        <button type="button" onClick={onClose} aria-label="Back to the photos" data-testid="photo-back">
          <Icon name="chevronLeft" size={22} />
        </button>
        <span data-testid="photo-counter">
          {at + 1} of {photos.length}
        </span>
        <span className="sep" />
        {canShareFiles(p) && (
          <button type="button" onClick={share} aria-label="Share" data-testid="photo-share">
            <Icon name="share" size={20} />
          </button>
        )}
        <button type="button" onClick={() => save(p)} aria-label="Download" data-testid="photo-download">
          <Icon name="download" size={20} />
        </button>
        <button
          type="button"
          className={confirm ? "danger" : ""}
          onClick={() => (confirm ? void deletePhoto(p.id) : setConfirm(true))}
          aria-label={confirm ? "Delete: tap again" : "Delete"}
          data-testid="photo-delete"
        >
          <Icon name="trash" size={20} />
          {confirm && <span>Delete?</span>}
        </button>
      </div>
      <div className="pg-viewer-stage">
        {at > 0 && (
          <button type="button" className="pg-nav prev" onClick={() => go(-1)} aria-label="Previous photo">
            <Icon name="chevronLeft" size={28} />
          </button>
        )}
        {url && (p.pano ? <PanoViewer url={url} label={p.caption} /> : <img src={url} alt={p.caption} draggable={false} data-testid="photo-full" />)}
        {at < photos.length - 1 && (
          <button type="button" className="pg-nav next" onClick={() => go(1)} aria-label="Next photo">
            <Icon name="chevronRight" size={28} />
          </button>
        )}
      </div>
      <div className="pg-viewer-caption">
        <b>{p.project}</b> · {when(p.taken)}
        <br />
        <span>
          {p.caption} · {p.width} × {p.height}
        </span>
        {shareNote && <div className="pg-note">{shareNote}</div>}
      </div>
    </div>
  );
}
