import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
const currentPrefix = 'DPAPI2:';
const legacyPrefix = 'DPAPI1:';
const macKeychainPrefix = 'KEYCHAIN1:';
const cache = new Map();



// macOS credentials are stored by the signed Keychain helper.


function keychainAccount(file) {
  return crypto.createHash('sha256').update(path.resolve(file)).digest('hex');
}
function macKeychain(mode, file, value = '') {
  const helper = process.env.CLIPASSIST_KEYCHAIN_HELPER || path.resolve(
    path.dirname(file), '..', 'runtime', 'keychain-helper',
  );
  if (!fs.existsSync(helper)) throw new Error('macOS 钥匙串保护组件不可用，未保存明文凭证。');
  const result = spawnSync(helper, [mode, keychainAccount(file)], {
    input: String(value), encoding: 'utf8', timeout: 15000, maxBuffer: 2 * 1024 * 1024,
  });
  if (result.error || result.status !== 0)
    throw new Error('macOS 钥匙串操作失败，未保存明文凭证。');
  return result.stdout || '';
}
export function writeProtectedSecret(file, value) {
  if (!value) {
    macKeychain('delete', file);
    fs.rmSync(file, {force:true}); cache.delete(file); return;
  }
  {
    const account = keychainAccount(file);
    macKeychain('set', file, String(value));
    fs.mkdirSync(path.dirname(file), {recursive:true, mode:0o700});
    const temporary = `${file}.${crypto.randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporary, `${macKeychainPrefix}${account}\n`, {encoding:'utf8',mode:0o600,flag:'wx'});
      fs.renameSync(temporary,file);
    } finally { fs.rmSync(temporary,{force:true}); }
    cache.delete(file);
    return;
  }
  
}
export function readProtectedSecret(file) {
  if (!fs.existsSync(file)) { cache.delete(file); return ''; }
  const stored = fs.readFileSync(file,'utf8').trim();
  if (!stored) return '';
  if (process.platform === 'darwin' && stored.startsWith(macKeychainPrefix)) {
    const account = stored.slice(macKeychainPrefix.length);
    if (!/^[a-f0-9]{64}$/.test(account) || account !== keychainAccount(file))
      throw new Error('macOS 钥匙串凭证索引无效，未加载凭证。');
    const saved = cache.get(file);
    if (saved?.stored === stored) return saved.value;
    const value = macKeychain('get', file).replace(/\r?\n$/, '');
    cache.set(file, {stored,value});
    return value;
  }
  if (stored.startsWith(currentPrefix)) {
    throw new Error('此凭证由另一台 Windows 设备保护，无法在 Mac 解密；请在 Mac 重新输入。');
    
  }
  if (stored.startsWith(legacyPrefix)) {
    throw new Error('此凭证由另一台 Windows 设备保护，无法在 Mac 解密；请在 Mac 重新输入。');
    
  }
  // Migrate credentials written by older versions as soon as they are read.
  // Keep legacy reads working on non-Windows platforms where DPAPI is absent.
  ;
  {
    // Migrate an old non-Windows plaintext credential to Keychain on first use.
    writeProtectedSecret(file, stored);
    return stored;
  }
  
}
