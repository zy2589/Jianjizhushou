import test from 'node:test';import assert from 'node:assert/strict';
import {exportElapsedSeconds} from '../core/editor_runtime/src/media/render.mjs';
test('finished exports keep their actual duration while another tab is still exporting',()=>{const job={startedAt:1000,endedAt:24000};assert.equal(exportElapsedSeconds(job,25000),23);assert.equal(exportElapsedSeconds(job,190000),23);assert.equal(exportElapsedSeconds({startedAt:1000},25000),24);});
