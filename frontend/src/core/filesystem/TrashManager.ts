import { browserFileSystemAdapter } from './BrowserFileSystemAdapter';
import { getBaseName, getParentPath, joinPath, normalizeSlashes } from './IFileSystemAdapter';
import { nativeFileSystemAdapter } from './NativeFileSystemAdapter';

export const TRASH_DIR_NAME = '.trash';
export const TRASH_ITEMS_DIR_NAME = 'items';
export const TRASH_MANIFEST_NAME = 'manifest.json';
export const TRASH_RETENTION_DAYS = 30;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * DAY_MS;

export function computeEffectiveExpiresAt(
  deletedAt: number,
  retentionDays: number,
): number | null {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
    return null;
  }
  return deletedAt + retentionDays * DAY_MS;
}

export function getExpiredTrashItems(
  items: TrashItem[],
  retentionDays: number,
  now = Date.now(),
): TrashItem[] {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
    return [];
  }
  return items.filter((item) => {
    const expiresAt = computeEffectiveExpiresAt(item.deletedAt, retentionDays);
    return expiresAt !== null && expiresAt <= now;
  });
}

export interface TrashItem {
  id: string;
  trashName: string;
  originalPath: string;
  name: string;
  kind: 'file' | 'folder';
  deletedAt: number;
  expiresAt: number;
}

interface TrashManifest {
  version: 1;
  items: TrashItem[];
}

export interface TrashWorkspaceRoot {
  rootPath?: string | null;
  rootHandle?: any | null;
}

export interface TrashNodeInput {
  path: string;
  name: string;
  absolutePath?: string;
  handle?: any;
  parentHandle?: any;
  children?: unknown[];
}

function isNativeRoot(root: TrashWorkspaceRoot): string | null {
  if (root.rootPath && typeof root.rootPath === 'string') {
    return normalizeSlashes(root.rootPath);
  }
  if (typeof root.rootHandle === 'string' && root.rootHandle.trim()) {
    return normalizeSlashes(root.rootHandle);
  }
  return null;
}

function makeTrashId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${Date.now()}-${rand}`;
}

export function formatRemainingRetention(expiresAt: number | null, now = Date.now()): string {
  if (expiresAt === null || expiresAt >= Number.MAX_SAFE_INTEGER / 2) {
    return 'Never expires';
  }
  const diff = expiresAt - now;
  if (diff <= 0) return 'Expired';
  const totalHours = Math.floor(diff / (60 * 60 * 1000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days >= 1) {
    return hours > 0 ? `${days}d ${hours}h left` : `${days}d left`;
  }
  if (hours >= 1) {
    return `${hours}h left`;
  }
  return '< 1h left';
}

function buildDisambiguatedName(originalName: string, kind: 'file' | 'folder', attempt: number): string {
  const suffix = attempt === 1 ? ' (restored)' : ` (restored ${attempt})`;
  if (kind === 'folder') {
    return `${originalName}${suffix}`;
  }
  const dotIdx = originalName.lastIndexOf('.');
  if (dotIdx <= 0) {
    return `${originalName}${suffix}`;
  }
  return `${originalName.slice(0, dotIdx)}${suffix}${originalName.slice(dotIdx)}`;
}

async function getBrowserSubdir(
  rootHandle: any,
  segments: string[],
  create: boolean,
): Promise<any | null> {
  let current = rootHandle;
  for (const seg of segments) {
    if (!seg) continue;
    try {
      current = await current.getDirectoryHandle(seg, { create });
    } catch {
      return null;
    }
  }
  return current;
}

async function copyBrowserFileToDir(srcFileHandle: any, destDirHandle: any, destName: string): Promise<void> {
  const fileData = await srcFileHandle.getFile();
  const destFileHandle = await destDirHandle.getFileHandle(destName, { create: true });
  const writable = await destFileHandle.createWritable();
  try {
    await writable.write(await fileData.arrayBuffer());
    await writable.close();
  } catch (err) {
    if (typeof writable.abort === 'function') {
      await writable.abort().catch(() => {});
    }
    throw err;
  }
}

async function copyBrowserDirToParent(
  srcDirHandle: any,
  destParentHandle: any,
  destName: string,
): Promise<void> {
  const newDirHandle = await destParentHandle.getDirectoryHandle(destName, { create: true });
  for await (const [entryName, entryHandle] of srcDirHandle.entries()) {
    if (entryHandle.kind === 'file') {
      await copyBrowserFileToDir(entryHandle, newDirHandle, entryName);
    } else if (entryHandle.kind === 'directory') {
      await copyBrowserDirToParent(entryHandle, newDirHandle, entryName);
    }
  }
}

async function browserEntryExists(dirHandle: any, name: string, kind: 'file' | 'folder'): Promise<boolean> {
  try {
    if (kind === 'folder') {
      await dirHandle.getDirectoryHandle(name);
    } else {
      await dirHandle.getFileHandle(name);
    }
    return true;
  } catch {
    return false;
  }
}

async function readManifest(root: TrashWorkspaceRoot): Promise<TrashManifest> {
  const nativeRoot = isNativeRoot(root);
  if (nativeRoot) {
    const manifestPath = joinPath(joinPath(nativeRoot, TRASH_DIR_NAME), TRASH_MANIFEST_NAME);
    try {
      if (!(await nativeFileSystemAdapter.exists(manifestPath))) {
        return { version: 1, items: [] };
      }
      const res = await nativeFileSystemAdapter.readFile(manifestPath, { binary: false });
      const parsed = JSON.parse(res.content || '{}') as Partial<TrashManifest>;
      return {
        version: 1,
        items: Array.isArray(parsed.items) ? parsed.items : [],
      };
    } catch {
      return { version: 1, items: [] };
    }
  }

  if (!root.rootHandle || typeof root.rootHandle.getDirectoryHandle !== 'function') {
    return { version: 1, items: [] };
  }

  try {
    const trashDir = await getBrowserSubdir(root.rootHandle, [TRASH_DIR_NAME], false);
    if (!trashDir) return { version: 1, items: [] };
    const manifestHandle = await trashDir.getFileHandle(TRASH_MANIFEST_NAME);
    const res = await browserFileSystemAdapter.readFile(manifestHandle, { binary: false });
    const parsed = JSON.parse(res.content || '{}') as Partial<TrashManifest>;
    return {
      version: 1,
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch {
    return { version: 1, items: [] };
  }
}

async function writeManifest(root: TrashWorkspaceRoot, manifest: TrashManifest): Promise<void> {
  const payload = JSON.stringify(manifest, null, 2);
  const nativeRoot = isNativeRoot(root);
  if (nativeRoot) {
    const trashDir = joinPath(nativeRoot, TRASH_DIR_NAME);
    await nativeFileSystemAdapter.ensureDirectory(trashDir);
    await nativeFileSystemAdapter.ensureDirectory(joinPath(trashDir, TRASH_ITEMS_DIR_NAME));
    const manifestPath = joinPath(trashDir, TRASH_MANIFEST_NAME);
    await nativeFileSystemAdapter.writeFile(manifestPath, payload, { force: true }, TRASH_MANIFEST_NAME);
    return;
  }

  if (!root.rootHandle || typeof root.rootHandle.getDirectoryHandle !== 'function') {
    throw new Error('Workspace root handle unavailable for Trash.');
  }
  const trashDir = await getBrowserSubdir(root.rootHandle, [TRASH_DIR_NAME], true);
  await getBrowserSubdir(trashDir, [TRASH_ITEMS_DIR_NAME], true);
  const manifestHandle = await trashDir.getFileHandle(TRASH_MANIFEST_NAME, { create: true });
  await browserFileSystemAdapter.writeFile(manifestHandle, payload, { force: true }, TRASH_MANIFEST_NAME);
}

export class TrashManager {
  async listTrashItems(root: TrashWorkspaceRoot): Promise<TrashItem[]> {
    const manifest = await readManifest(root);
    return [...manifest.items].sort((a, b) => b.deletedAt - a.deletedAt);
  }

  async purgeExpiredTrash(
    root: TrashWorkspaceRoot,
    now = Date.now(),
    retentionDays?: number,
  ): Promise<{ purgedCount: number; remaining: TrashItem[] }> {
    const manifest = await readManifest(root);
    if (manifest.items.length === 0) {
      return { purgedCount: 0, remaining: [] };
    }

    if (retentionDays !== undefined && retentionDays <= 0) {
      return {
        purgedCount: 0,
        remaining: [...manifest.items].sort((a, b) => b.deletedAt - a.deletedAt),
      };
    }

    const isExpired = (item: TrashItem) => {
      if (retentionDays !== undefined) {
        const effective = computeEffectiveExpiresAt(item.deletedAt, retentionDays);
        return effective !== null && effective <= now;
      }
      return item.expiresAt <= now;
    };

    const expired = manifest.items.filter(isExpired);
    if (expired.length === 0) {
      return {
        purgedCount: 0,
        remaining: [...manifest.items].sort((a, b) => b.deletedAt - a.deletedAt),
      };
    }

    const nativeRoot = isNativeRoot(root);
    for (const item of expired) {
      try {
        if (nativeRoot) {
          const itemAbs = joinPath(
            joinPath(joinPath(nativeRoot, TRASH_DIR_NAME), TRASH_ITEMS_DIR_NAME),
            item.trashName,
          );
          if (await nativeFileSystemAdapter.exists(itemAbs)) {
            await nativeFileSystemAdapter.deleteEntry(itemAbs, item.kind === 'folder');
          }
        } else if (root.rootHandle) {
          const itemsDir = await getBrowserSubdir(
            root.rootHandle,
            [TRASH_DIR_NAME, TRASH_ITEMS_DIR_NAME],
            false,
          );
          if (itemsDir) {
            await itemsDir.removeEntry(item.trashName, { recursive: item.kind === 'folder' }).catch(() => {});
          }
        }
      } catch {
        // Ignore missing item during expiration purge
      }
    }

    const remaining = manifest.items.filter((item) => !isExpired(item));
    await writeManifest(root, { version: 1, items: remaining });
    return {
      purgedCount: expired.length,
      remaining: [...remaining].sort((a, b) => b.deletedAt - a.deletedAt),
    };
  }

  async moveToTrash(
    root: TrashWorkspaceRoot,
    node: TrashNodeInput,
    now = Date.now(),
    retentionDays = TRASH_RETENTION_DAYS,
  ): Promise<TrashItem> {
    const kind: 'file' | 'folder' = Array.isArray(node.children) ? 'folder' : 'file';
    const id = makeTrashId();
    const trashName = `${id}_${node.name}`;
    const effectiveExpiresAt = computeEffectiveExpiresAt(now, retentionDays);
    const item: TrashItem = {
      id,
      trashName,
      originalPath: normalizeSlashes(node.path),
      name: node.name,
      kind,
      deletedAt: now,
      expiresAt: effectiveExpiresAt ?? Number.MAX_SAFE_INTEGER,
    };

    const nativeRoot = isNativeRoot(root);
    if (nativeRoot) {
      const itemsDir = joinPath(joinPath(nativeRoot, TRASH_DIR_NAME), TRASH_ITEMS_DIR_NAME);
      await nativeFileSystemAdapter.ensureDirectory(itemsDir);
      const srcAbs = node.absolutePath
        ? normalizeSlashes(node.absolutePath)
        : joinPath(nativeRoot, node.path);
      const destAbs = joinPath(itemsDir, trashName);
      await nativeFileSystemAdapter.renameEntry(srcAbs, destAbs, kind === 'folder');
    } else {
      if (!root.rootHandle || !node.parentHandle) {
        throw new Error('Cannot move item to trash without parent handle.');
      }
      const itemsDir = await getBrowserSubdir(
        root.rootHandle,
        [TRASH_DIR_NAME, TRASH_ITEMS_DIR_NAME],
        true,
      );
      if (kind === 'folder') {
        await copyBrowserDirToParent(node.handle, itemsDir, trashName);
      } else {
        await copyBrowserFileToDir(node.handle, itemsDir, trashName);
      }
      await node.parentHandle.removeEntry(node.name, { recursive: kind === 'folder' });
    }

    const manifest = await readManifest(root);
    manifest.items.push(item);
    await writeManifest(root, manifest);
    return item;
  }

  async restoreTrashItem(
    root: TrashWorkspaceRoot,
    itemId: string,
  ): Promise<{ item: TrashItem; restoredPath: string; renamed: boolean }> {
    const manifest = await readManifest(root);
    const item = manifest.items.find((i) => i.id === itemId);
    if (!item) {
      throw new Error('Trash item not found.');
    }

    const parentRel = getParentPath(item.originalPath);
    const originalName = getBaseName(item.originalPath) || item.name;
    let finalName = originalName;
    let renamed = false;

    const nativeRoot = isNativeRoot(root);
    if (nativeRoot) {
      const targetParentAbs = parentRel ? joinPath(nativeRoot, parentRel) : nativeRoot;
      await nativeFileSystemAdapter.ensureDirectory(targetParentAbs);

      let attempt = 1;
      while (await nativeFileSystemAdapter.exists(joinPath(targetParentAbs, finalName))) {
        finalName = buildDisambiguatedName(originalName, item.kind, attempt);
        renamed = true;
        attempt += 1;
      }

      const trashItemAbs = joinPath(
        joinPath(joinPath(nativeRoot, TRASH_DIR_NAME), TRASH_ITEMS_DIR_NAME),
        item.trashName,
      );
      const destAbs = joinPath(targetParentAbs, finalName);
      await nativeFileSystemAdapter.renameEntry(trashItemAbs, destAbs, item.kind === 'folder');
    } else {
      if (!root.rootHandle) {
        throw new Error('Workspace root handle unavailable.');
      }
      const itemsDir = await getBrowserSubdir(
        root.rootHandle,
        [TRASH_DIR_NAME, TRASH_ITEMS_DIR_NAME],
        false,
      );
      if (!itemsDir) {
        throw new Error('Trash storage folder not found.');
      }
      const parentSegments = parentRel ? parentRel.split('/').filter(Boolean) : [];
      const targetParentHandle = await getBrowserSubdir(root.rootHandle, parentSegments, true);

      let attempt = 1;
      while (
        (await browserEntryExists(targetParentHandle, finalName, 'file')) ||
        (await browserEntryExists(targetParentHandle, finalName, 'folder'))
      ) {
        finalName = buildDisambiguatedName(originalName, item.kind, attempt);
        renamed = true;
        attempt += 1;
      }

      if (item.kind === 'folder') {
        const srcDir = await itemsDir.getDirectoryHandle(item.trashName);
        await copyBrowserDirToParent(srcDir, targetParentHandle, finalName);
      } else {
        const srcFile = await itemsDir.getFileHandle(item.trashName);
        await copyBrowserFileToDir(srcFile, targetParentHandle, finalName);
      }
      await itemsDir.removeEntry(item.trashName, { recursive: item.kind === 'folder' });
    }

    const updatedItems = manifest.items.filter((i) => i.id !== itemId);
    await writeManifest(root, { version: 1, items: updatedItems });
    const restoredPath = parentRel ? `${parentRel}/${finalName}` : finalName;
    return { item, restoredPath, renamed };
  }

  async permanentlyDeleteTrashItem(root: TrashWorkspaceRoot, itemId: string): Promise<void> {
    const manifest = await readManifest(root);
    const item = manifest.items.find((i) => i.id === itemId);
    if (!item) return;

    const nativeRoot = isNativeRoot(root);
    if (nativeRoot) {
      const trashItemAbs = joinPath(
        joinPath(joinPath(nativeRoot, TRASH_DIR_NAME), TRASH_ITEMS_DIR_NAME),
        item.trashName,
      );
      if (await nativeFileSystemAdapter.exists(trashItemAbs)) {
        await nativeFileSystemAdapter.deleteEntry(trashItemAbs, item.kind === 'folder');
      }
    } else if (root.rootHandle) {
      const itemsDir = await getBrowserSubdir(
        root.rootHandle,
        [TRASH_DIR_NAME, TRASH_ITEMS_DIR_NAME],
        false,
      );
      if (itemsDir) {
        await itemsDir.removeEntry(item.trashName, { recursive: item.kind === 'folder' }).catch(() => {});
      }
    }

    const updatedItems = manifest.items.filter((i) => i.id !== itemId);
    await writeManifest(root, { version: 1, items: updatedItems });
  }

  async emptyTrash(root: TrashWorkspaceRoot): Promise<void> {
    const manifest = await readManifest(root);
    const nativeRoot = isNativeRoot(root);
    for (const item of manifest.items) {
      try {
        if (nativeRoot) {
          const trashItemAbs = joinPath(
            joinPath(joinPath(nativeRoot, TRASH_DIR_NAME), TRASH_ITEMS_DIR_NAME),
            item.trashName,
          );
          if (await nativeFileSystemAdapter.exists(trashItemAbs)) {
            await nativeFileSystemAdapter.deleteEntry(trashItemAbs, item.kind === 'folder');
          }
        } else if (root.rootHandle) {
          const itemsDir = await getBrowserSubdir(
            root.rootHandle,
            [TRASH_DIR_NAME, TRASH_ITEMS_DIR_NAME],
            false,
          );
          if (itemsDir) {
            await itemsDir.removeEntry(item.trashName, { recursive: item.kind === 'folder' }).catch(() => {});
          }
        }
      } catch {
        // Continue emptying remaining items
      }
    }
    await writeManifest(root, { version: 1, items: [] });
  }
}

export const trashManager = new TrashManager();
