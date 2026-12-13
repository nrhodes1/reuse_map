import { del, get, set } from 'idb-keyval';
import { useEffect, useState } from 'react';

/**
 * Photos are shrunk and kept on the device (local:<id>) until the next
 * sync uploads them; then the record holds the uploaded URL instead.
 */
export const isLocal = (ref: string) => ref.startsWith('local:');

export async function addPhoto(file: Blob): Promise<string> {
  const blob = await shrink(file);
  const id = crypto.randomUUID();
  await set(`photo:${id}`, blob);
  return `local:${id}`;
}

export const getLocalPhoto = (ref: string) => get<Blob>(`photo:${ref.slice(6)}`);
export const dropLocalPhoto = (ref: string) => del(`photo:${ref.slice(6)}`);

async function shrink(file: Blob, max = 1600, quality = 0.82): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', quality));
  } catch {
    return file;
  }
}

const urls = new Map<string, string>();

/** A displayable URL for a photo reference. */
export function usePhoto(ref?: string): string | undefined {
  const [url, setUrl] = useState(() => (ref && !isLocal(ref) ? ref : ref ? urls.get(ref) : undefined));
  useEffect(() => {
    if (!ref) return setUrl(undefined);
    if (!isLocal(ref)) return setUrl(ref);
    if (urls.has(ref)) return setUrl(urls.get(ref));
    let dead = false;
    getLocalPhoto(ref).then((b) => {
      if (!b || dead) return;
      const u = URL.createObjectURL(b);
      urls.set(ref, u);
      setUrl(u);
    });
    return () => {
      dead = true;
    };
  }, [ref]);
  return url;
}
