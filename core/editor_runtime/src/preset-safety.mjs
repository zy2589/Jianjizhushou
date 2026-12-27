// Shared by persisted templates and the UI, including legacy/imported templates.
export function sanitizePresetStyle(style, depth = 0) {
  const safe = {};
  if (depth > 6) return safe;
  if (!style || typeof style !== 'object' || Array.isArray(style)) return safe;
  for (const [key, value] of Object.entries(style)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,80}$/.test(key) || ['constructor','prototype','__proto__'].includes(key)) continue;
    if (key === 'sourceVideoKitStyle' && value && typeof value === 'object' && !Array.isArray(value)) {
      safe[key] = sanitizePresetStyle(value, depth + 1);
    } else if (typeof value === 'boolean') safe[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) safe[key] = value;
    else if (typeof value === 'string' && value.length <= 200 &&
      !/[<>"'`\\;{}\r\n\x00-\x1f]/.test(value) && !/url\s*\(|expression\s*\(|@import/i.test(value)) safe[key] = value;
  }
  return safe;
}

export function sanitizeSvgPaint(value, fallback = "#68A9A2") {
  const color = String(value ?? "").trim();
  return /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(color) ? color : fallback;
}
