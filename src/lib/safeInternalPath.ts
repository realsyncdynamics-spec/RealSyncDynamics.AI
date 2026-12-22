/**
 * Open-redirect guard for `?next=` resume paths.
 * Only same-origin relative paths starting with `/` (not `//evil`).
 */
export function safeInternalPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const path = raw.trim();
  // Browsers normalize backslashes as URL separators; controls are not paths.
  if (!path.startsWith('/') || path.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(path)) return null;
  return path;
}

