// The photos kept in this browser (src/ui/photos/store), as React state that
// follows every one taken or deleted.

import { useEffect, useState } from "react";
import { listPhotos, onPhotos, type Photo } from "./store";

export function usePhotos(): Photo[] {
  const [photos, setPhotos] = useState<Photo[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => void listPhotos().then((p) => live && setPhotos(p));
    load();
    const off = onPhotos(load);
    return () => {
      live = false;
      off();
    };
  }, []);
  return photos;
}
