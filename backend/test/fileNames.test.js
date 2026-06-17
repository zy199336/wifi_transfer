import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeMaybeMojibake, normalizeUploadedFileName } from '../src/fileNames.js';

test('decodes UTF-8 filenames that were interpreted as latin1', () => {
  const correct = '附件3 2026年四川省高等教育.doc';
  const mojibake = Buffer.from(correct, 'utf8').toString('latin1');
  assert.equal(decodeMaybeMojibake(mojibake), correct);
});

test('keeps already correct filenames unchanged', () => {
  assert.equal(normalizeUploadedFileName('report.docx'), 'report.docx');
});

test('strips path segments from uploaded filenames', () => {
  assert.equal(normalizeUploadedFileName('C:\\fakepath\\报告.docx'), '报告.docx');
});
