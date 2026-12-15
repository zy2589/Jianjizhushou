import path from 'node:path';
import os from 'node:os';
export function applicationRoot() {
  if (process.env.CLIPASSIST_STORAGE_ROOT) return process.env.CLIPASSIST_STORAGE_ROOT;
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', '剪辑助手', '用户数据');
  return path.join(
    process.env.USERPROFILE || os.homedir(),
    'Documents', 'ChatGPT', '剪辑助手', '用户数据',
  );
}
export function applicationDataRoot() {
  return process.env.CLIPASSIST_SUPPORT_ROOT || path.join(applicationRoot(), '编辑器数据');
}
