import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/01-core-state.js', import.meta.url), 'utf8');
const functions = source.slice(source.indexOf('      function sourceFrameRate()'), source.indexOf('      function frameBoundedTime('));
function seekAt(rate, time) {
  const context = vm.createContext({state:{video:{frameRate:rate},sourceDuration:1000}, clamp:(x,a,b)=>Math.max(a,Math.min(b,x))});
  vm.runInContext(functions, context);
  return vm.runInContext(`previewSourceSeekTime(${time})`, context);
}
test('source seeking preserves fractional frame rates over long cuts', () => {
  for (const rate of [27.5, 48.5, 25, 24000/1001, 30000/1001, 60000/1001]) {
    const frame = 7000;
    const actual = seekAt(rate, frame/rate);
    assert.equal(Math.floor(actual*rate), frame, `source frame at ${rate} fps`);
  }
});
