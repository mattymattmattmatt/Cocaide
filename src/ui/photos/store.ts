// Photos taken in the walkthroughs (the VR camera, the phone's shutter): kept
// in this browser (IndexedDB), not in the project file, so a project stays
// small however many are taken. Each photo is a JPEG with a small thumbnail
// for the gallery, the project it was taken in, when, and a caption of how
// (the lens, the sun's time). Where IndexedDB can't be used (a private window)
// they are kept until the page closes. Listeners hear every change.

export interface Photo {
  id: string;
  /** The project's name when it was taken. */
  project: string;
  /** ISO time it was taken. */
  taken: string;
  width: number;
  height: number;
  /** Where it was taken: in VR, or walking through on a phone. */
  from: "vr" | "phone";
  /** "24 mm · 3:2 · sun 21 Jun 15:00". */
  caption: string;
  /** A 360° panorama (equirectangular, twice as wide as high): looked round in the viewer, not just shown. */
  pano?: boolean;
  blob: Blob;
  thumb: Blob;
}

const DB = "cocaide-photos";
const STORE = "photos";
let dbp: Promise<IDBDatabase | null> | null = null;
const memory = new Map<string, Photo>();
const listeners = new Set<() => void>();

function open(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbp;
}

function tx<T>(db: IDBDatabase, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = run(t.objectStore(STORE));
    t.oncomplete = () => resolve(r.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const tell = () => {
  for (const l of listeners) l();
};

/** Hear every photo added or taken away. Returns the unsubscribe. */
export function onPhotos(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** A thumbnail of an image: its long side `size` px, as a JPEG. */
export async function thumbnail(blob: Blob, size = 360): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(blob);
    const k = size / Math.max(bmp.width, bmp.height);
    const w = Math.max(1, Math.round(bmp.width * Math.min(1, k)));
    const h = Math.max(1, Math.round(bmp.height * Math.min(1, k)));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    if (!g) return blob;
    g.imageSmoothingQuality = "high";
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    return await new Promise<Blob>((res) => c.toBlob((b) => res(b ?? blob), "image/jpeg", 0.8));
  } catch {
    return blob;
  }
}

let seq = 0;
/** Keep a photo (its thumbnail made here). Returns it as kept. */
export async function savePhoto(p: Omit<Photo, "id" | "thumb"> & { thumb?: Blob }): Promise<Photo> {
  const photo: Photo = { ...p, id: `photo_${Date.now().toString(36)}${(seq++).toString(36)}`, thumb: p.thumb ?? (await thumbnail(p.blob)) };
  const db = await open();
  if (db) {
    try {
      await tx(db, "readwrite", (s) => s.put(photo));
    } catch {
      memory.set(photo.id, photo);
    }
  } else memory.set(photo.id, photo);
  tell();
  return photo;
}

/** Every photo kept, newest first. */
export async function listPhotos(): Promise<Photo[]> {
  const db = await open();
  let all: Photo[] = [...memory.values()];
  if (db) {
    try {
      all = [...all, ...((await tx(db, "readonly", (s) => s.getAll())) as Photo[])];
    } catch {
      /* the memory's alone */
    }
  }
  return all.sort((a, b) => (a.taken < b.taken ? 1 : a.taken > b.taken ? -1 : a.id < b.id ? 1 : -1));
}

export async function deletePhoto(id: string): Promise<void> {
  memory.delete(id);
  const db = await open();
  if (db) {
    try {
      await tx(db, "readwrite", (s) => s.delete(id));
    } catch {
      /* gone from memory at least */
    }
  }
  tell();
}

/** A file name for a photo: the project's name and when, "Shed 2026-12-07 14-05-09.jpg". */
export function photoFileName(p: Pick<Photo, "project" | "taken">): string {
  const name = (p.project || "Cocaide").replace(/\.cocaide(\.json)?$/i, "").replace(/[\\/:*?"<>|]+/g, " ").trim() || "Cocaide";
  const t = p.taken.slice(0, 19).replace("T", " ").replace(/:/g, "-");
  return `${name} ${t}.jpg`;
}

/** An RGBA pixel buffer read from WebGL (bottom row first) as a JPEG. */
export async function pixelsToJpeg(pixels: Uint8Array | Uint8ClampedArray, width: number, height: number, quality = 0.92): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const g = c.getContext("2d")!;
  const img = g.createImageData(width, height);
  const row = width * 4;
  for (let y = 0; y < height; y++) img.data.set(pixels.subarray((height - 1 - y) * row, (height - y) * row), y * row);
  // Opaque, whatever the alpha the scene was drawn with.
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  g.putImageData(img, 0, 0);
  return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Could not make the photo"))), "image/jpeg", quality));
}
