import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latestAutosave } from '../src/autosave';

test('還原時比較實際時間，忽略無效資料，兩份同時保存時優先完整紀錄', () => {
  const project = { cad: { elements: [] } };
  const db = { project, savedAt: '2026-10-01T00:00:00Z' };
  const local = { project, savedAt: '2026-10-01T08:03:00+08:00' };
  assert.equal(latestAutosave(db, local), local);
  assert.equal(latestAutosave(local, db), local);
  assert.equal(latestAutosave(db, { ...db, omittedBackground: true }), db);
  assert.equal(latestAutosave(db, { savedAt: local.savedAt }, { project, savedAt: 'invalid' }), db);
  assert.equal(latestAutosave(undefined, null, {}, 'invalid'), null);
});
