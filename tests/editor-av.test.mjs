import test from "node:test";
import assert from "node:assert/strict";
import { transcriptOnPlacedClips, normalizeLocalWhisperModel } from "../core/editor_runtime/src/whisper.mjs";
import { restoreVadTranscriptTimes } from "../core/editor_runtime/src/speech-vad.mjs";

test("VAD restores late word offsets without collapsing them to the beginning", () => {
  const result=restoreVadTranscriptTimes([{text:'late',start:6,end:6.3}],
    [{compactStart:0,compactEnd:10,sourceStart:20,sourceEnd:30}]);
  assert.equal(result[0].start,26);
  assert.equal(result[0].end,26.3);
});

test("placed captions follow cuts, reordering, gaps and speed", () => {
  const words = [
    {text:"one",start:0,end:1}, {text:"removed",start:2,end:3},
    {text:"two",start:6,end:7}
  ];
  const clips = [
    {sourceStart:0,sourceEnd:1,start:3,end:4},
    {sourceStart:6,sourceEnd:8,start:0,end:1}
  ];
  assert.deepEqual(transcriptOnPlacedClips(words, clips), [
    {text:"two",start:0,end:0.5}, {text:"one",start:3,end:4}
  ]);
});

test("a word at a split is not duplicated", () => {
  const clips = [0,1].map(start=>({start,end:start+1,sourceStart:start,sourceEnd:start+1}));
  assert.deepEqual(transcriptOnPlacedClips([{text:"hello",start:0.75,end:1.25}],clips),
    [{text:"hello",start:1,end:1.25}]);
});

test("Tiny is selectable without changing the default", () => {
  assert.equal(normalizeLocalWhisperModel("tiny"),"tiny");
  assert.ok(['large-v3-q5','turbo-q5'].includes(normalizeLocalWhisperModel("")));
});
