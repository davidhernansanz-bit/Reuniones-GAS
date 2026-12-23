import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordingProgress } from '../src/progress.js';

test('recording progress advances by upload, transcribed parts and digest, reserving 100 for the final result', () => {
  const stages = [
    {status:'uploading', upload:0},
    {status:'uploading', upload:0.5},
    {status:'uploading', upload:1},
    {status:'transcribing', processed:0, total:2},
    {status:'transcribing', processed:1, total:2},
    {status:'analyzing'},
    {status:'analyzing', analysis_percent:50},
    {status:'analyzing', analysis_percent:100},
    {status:'completed'},
  ];
  assert.deepEqual(stages.map(recordingProgress), [0,15,29,30,55,80,87,95,100]);
  assert.equal(recordingProgress({status:'review'}),100);
});

test('interrupted uploads and failed jobs have no invented percentage', () => {
  assert.equal(recordingProgress({status:'uploading'}),null);
  assert.equal(recordingProgress({status:'failed'}),null);
});
