import { isDesktopRuntime, joinPath } from './IFileSystemAdapter';
import { nativeFileSystemAdapter } from './NativeFileSystemAdapter';
import { assertSafeRelativePath } from '../agent/PathGuard';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

const objectUrlCache = new Map<string, string>();
const memoryAssetBytes = new Map<string, Uint8Array>();

export function clearWorkspaceAssetCache(): void {
  objectUrlCache.clear();
  memoryAssetBytes.clear();
}

function sanitizeAssetName(filename: string): string {
  const dotIdx = filename.lastIndexOf('.');
  const rawStem = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
  const rawExt = dotIdx > 0 ? filename.slice(dotIdx).toLowerCase() : '.png';
  const safeStem =
    rawStem
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'image';
  const safeExt = /^\.[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : '.png';
  const hash = Math.random().toString(36).slice(2, 8);
  return `${safeStem}-${hash}${safeExt}`;
}

function uint8ToDataUrl(bytes: Uint8Array, mimeType: string): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === 'function') {
    return `data:${mimeType};base64,${btoa(binary)}`;
  }
  return '';
}

function guessMimeType(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

export async function saveWorkspaceImageAsset(file: File): Promise<{ src: string; alt: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const safeFilename = sanitizeAssetName(file.name || 'image.png');
  const relativePath = `assets/${safeFilename}`;
  const alt = file.name.replace(/\.[^.]+$/, '') || 'Image';

  memoryAssetBytes.set(relativePath, bytes);
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(new Blob([bytes], { type: file.type || guessMimeType(relativePath) }));
    objectUrlCache.set(relativePath, url);
  }

  const state = useWorkspaceStore.getState();

  try {
    if (isDesktopRuntime() && state.rootFolder?.absolutePath) {
      const assetsDir = joinPath(state.rootFolder.absolutePath, 'assets');
      await nativeFileSystemAdapter.ensureDirectory(assetsDir);
      const targetPath = joinPath(assetsDir, safeFilename);
      await nativeFileSystemAdapter.writeFile(targetPath, bytes, { force: true });
      return { src: relativePath, alt };
    }

    if (state.rootHandle && typeof state.rootHandle.getDirectoryHandle === 'function') {
      const assetsHandle = await state.rootHandle.getDirectoryHandle('assets', { create: true });
      const fileHandle = await assetsHandle.getFileHandle(safeFilename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(bytes);
      await writable.close();
      return { src: relativePath, alt };
    }
  } catch (err) {
    console.warn('Could not persist image to workspace assets folder, falling back to data URL:', err);
  }

  // Fallback when no workspace is mounted: inline data URL so image still renders/exports
  if (!state.rootFolder?.absolutePath && !state.rootHandle) {
    const dataUrl = uint8ToDataUrl(bytes, file.type || guessMimeType(relativePath));
    if (dataUrl) {
      return { src: dataUrl, alt };
    }
  }

  return { src: relativePath, alt };
}

export async function resolveWorkspaceImageUrl(src: string): Promise<string> {
  if (!src) return '';
  if (
    src.startsWith('http://') ||
    src.startsWith('https://') ||
    src.startsWith('data:') ||
    src.startsWith('blob:')
  ) {
    return src;
  }

  const cached = objectUrlCache.get(src);
  if (cached) return cached;

  const bytes = await readWorkspaceAssetBytes(src);
  if (bytes && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: guessMimeType(src) }));
    objectUrlCache.set(src, url);
    return url;
  }
  return src;
}

export async function readWorkspaceAssetBytes(src: string): Promise<Uint8Array | null> {
  if (!src) return null;
  const cachedBytes = memoryAssetBytes.get(src);
  if (cachedBytes) return cachedBytes;

  if (src.startsWith('data:')) {
    const commaIdx = src.indexOf(',');
    if (commaIdx !== -1 && typeof atob === 'function') {
      const b64 = src.slice(commaIdx + 1);
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return arr;
    }
    return null;
  }

  let safeSrc: string;
  try {
    safeSrc = assertSafeRelativePath(src);
  } catch {
    return null;
  }

  const state = useWorkspaceStore.getState();
  try {
    if (isDesktopRuntime() && state.rootFolder?.absolutePath) {
      const absPath = joinPath(state.rootFolder.absolutePath, safeSrc);
      const res = await nativeFileSystemAdapter.readFile(absPath, { binary: true });
      if (!res.binaryContent) return null;
      const u8 = new Uint8Array(res.binaryContent);
      memoryAssetBytes.set(src, u8);
      return u8;
    }
    if (state.rootHandle && typeof state.rootHandle.getDirectoryHandle === 'function') {
      const segments = safeSrc.split('/').filter(Boolean);
      let dir = state.rootHandle;
      for (let i = 0; i < segments.length - 1; i++) {
        dir = await dir.getDirectoryHandle(segments[i]);
      }
      const fh = await dir.getFileHandle(segments[segments.length - 1]);
      const f = await fh.getFile();
      const u8 = new Uint8Array(await f.arrayBuffer());
      memoryAssetBytes.set(src, u8);
      return u8;
    }
  } catch {
    return null;
  }
  return null;
}
