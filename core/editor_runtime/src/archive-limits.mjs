// Fixed upper bounds; callers may lower these for diagnostics/tests, never raise them.
export const ARCHIVE_LIMITS = Object.freeze({
  maxEntries: 100000,
  maxTotalBytes: 64 * 1024 ** 3,
  maxFileBytes: 16 * 1024 ** 3,
  maxArchiveBytes: 32 * 1024 ** 3,
  timeoutMs: 10 * 60 * 1000,
});
export function archiveLimits(input = {}) {
  return Object.fromEntries(Object.entries(ARCHIVE_LIMITS).map(([key, maximum]) => {
    const value = input[key] ?? maximum;
    if (!Number.isSafeInteger(value) || value < 1 || value > maximum)
      throw new Error(`备份安全限制无效：${key}`);
    return [key, value];
  }));
}
