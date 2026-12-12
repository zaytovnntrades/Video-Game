import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QualityManager } from '../web/js/client/quality.js';

const feed = (qm, fps, secs) => { for (let i = 0; i < fps * secs; i++) qm.tick(1 / fps); };

test('auto quality steps down when slow and never climbs back to a level that dropped frames', () => {
  const qm = new QualityManager('auto'); qm.level = 'high'; qm.ceiling = 2;
  feed(qm, 40, 3); assert.equal(qm.level, 'medium', 'slow at High drops to Medium');
  feed(qm, 60, 60); assert.equal(qm.level, 'medium', 'smooth at Medium stays there: High already failed');
  feed(qm, 40, 6); assert.equal(qm.level, 'low');
});

test('auto quality climbs when there is headroom, and fixed settings never change', () => {
  const qm = new QualityManager('auto'); qm.level = 'low';
  feed(qm, 60, 60); assert.equal(qm.level, 'high');
  const fixed = new QualityManager('medium'); feed(fixed, 30, 10); assert.equal(fixed.level, 'medium');
});
