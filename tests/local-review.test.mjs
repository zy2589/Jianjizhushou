import test from "node:test";
import assert from "node:assert/strict";
import {whisperReviewWindow} from "../core/editor_runtime/src/whisper-audio-review.mjs";
import {normalizeReviewProvider,catalogForProvider,antigravityLoginFailure,resolveCliFile,antigravitySearchPaths} from "../core/editor_runtime/src/ai-settings.mjs";
import {preferredWhisperModel} from '../core/editor_runtime/src/whisper-model-policy.mjs';

test('32 GB Mac prefers the complete multilingual model; smaller Macs retain Turbo',()=>{
  assert.equal(preferredWhisperModel({platform:'darwin',memoryBytes:32*1024**3}),'large-v3-q5');
  assert.equal(preferredWhisperModel({platform:'darwin',memoryBytes:16*1024**3}),'turbo-q5');
  assert.equal(preferredWhisperModel({platform:'win32',memoryBytes:32*1024**3}),'turbo-q5');
  assert.ok(catalogForProvider('whisper-local').some(model=>model.id==='whisper-large-v3-q5'));
});

test("Mac does not select a transferred Windows login executable",{skip:process.platform==='win32'},()=>{
  assert.equal(resolveCliFile('/tmp/agy.exe'),'');
  assert.ok(antigravitySearchPaths().every(p=>!/(AppData|\.exe$|\.cmd$)/i.test(p)));
});

test("Whisper review maps a sped-up timeline back to the retained source",()=>{
  const clips=[{start:2,end:6,sourceStart:20,sourceEnd:28}];
  const window=whisperReviewWindow({start:3,end:4},clips);
  assert.equal(window.start,20);assert.ok(Math.abs(window.duration-6.4)<1e-9);
});
test("Whisper refuses an issue spanning a source cut",()=>{
  const clips=[{start:0,end:2,sourceStart:0,sourceEnd:2},{start:2,end:4,sourceStart:8,sourceEnd:10}];
  assert.equal(whisperReviewWindow({start:1.8,end:2.2},clips),null);
});
test("Whisper clips context to the source length",()=>{
  assert.deepEqual(whisperReviewWindow({start:.2,end:.7},[],1),{start:0,duration:1});
});
test("Mac local review providers remain independently selectable",()=>{
  for(const provider of ["apple-local","whisper-local"])
    assert.equal(normalizeReviewProvider(provider),provider);
  assert.equal(catalogForProvider("apple-local")[0].id,"apple-on-device");
  assert.equal(catalogForProvider("whisper-local")[0].id,"whisper-tiny");
});
test("account eligibility is not reported as an invalid authorization code",()=>{
  const error=antigravityLoginFailure("Your current account is not eligible. Verify your account to continue.",1);
  assert.match(error,/资格/);
  assert.doesNotMatch(error,/授权码无效/);
});
