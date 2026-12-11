const PROTECTED_DIRS = new Set(['.git', '.studio', 'node_modules', '.trash']);
const DRIVE_LETTER_RE = /^[A-Za-z]:/;

/**
 * Validates and normalizes a workspace-relative file or folder path.
 * Blocks path traversal (`..`), absolute paths, Windows drive letters, and protected directories.
 */
export function assertSafeRelativePath(
  rawPath: string,
  options?: { allowRoot?: boolean },
): string {
  if (typeof rawPath !== 'string') {
    throw new Error('Path must be a string.');
  }
  const normalized = rawPath.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (!normalized || normalized === '.') {
    if (options?.allowRoot) return '';
    throw new Error('Path cannot be empty.');
  }
  if (normalized.startsWith('/') || DRIVE_LETTER_RE.test(normalized)) {
    throw new Error(`Absolute paths are not allowed: "${rawPath}".`);
  }

  const segments = normalized.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..') {
      throw new Error(`Path traversal segment "${seg}" is not allowed.`);
    }
    if (PROTECTED_DIRS.has(seg)) {
      throw new Error(`Access to protected directory "${seg}" is not allowed.`);
    }
  }
  return segments.join('/');
}
