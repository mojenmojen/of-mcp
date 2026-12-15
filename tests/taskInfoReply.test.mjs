// Unit tests for src/utils/taskInfoReply.ts (#140).
//
// get_task_by_id's reply says whether the task is flagged, straight after the
// ID line, as get_project_by_id's reply does for a project. Each test writes
// the whole expected reply out, so it also pins every other line of the text
// that moved here from the handler.
//
// Dates go in as fixed UTC strings, the form getTaskByIdOrName.js returns. The
// first test runs under a named time zone, America/Los_Angeles, so its date
// lines are written out in full as ISO 8601 with the offset (#139).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTaskInfoReply } from '../dist/test-build/taskInfoReply.mjs';

// Node re-reads TZ when process.env.TZ is assigned (tzset), so a test can run
// under a named zone. Restore the prior value afterwards. The same helper as in
// tests/dateUtils.test.mjs.
function withTZ(zone, fn) {
  const prev = process.env.TZ;
  process.env.TZ = zone;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
}

test('get_task_by_id: a flagged task shows Flagged: Yes straight after its ID (#140)', () => {
  const task = {
    id: 'abc123', name: 'SMOKE-140-task', note: 'SMOKE-140 note',
    completed: false, dropped: false, flagged: true,
    projectId: 'proj1', projectName: 'SMOKE-140-project',
    dueDate: '2026-06-26T06:00:00.000Z', deferDate: '2026-12-02T07:30:00.000Z',
    plannedDate: '2026-06-27T16:45:00.000Z', createdDate: '2026-01-15T18:20:30.456Z',
    hasChildren: false, childrenCount: 0, children: [],
    isRepeating: true, repetitionRule: 'FREQ=DAILY',
  };
  assert.equal(
    withTZ('America/Los_Angeles', () => formatTaskInfoReply(task, undefined)),
    '📋 **Task Information**\n' +
    '• **Name**: SMOKE-140-task\n' +
    '• **ID**: abc123\n' +
    '• **Flagged**: Yes\n' +
    '• **Note**: SMOKE-140 note\n' +
    '• **Project**: SMOKE-140-project (proj1)\n' +
    '• **Due Date**: 2026-06-25T23:00:00-07:00\n' +
    '• **Defer Date**: 2026-12-01T23:30:00-08:00\n' +
    '• **Planned Date**: 2026-06-27T09:45:00-07:00\n' +
    '• **Created**: 2026-01-15T10:20:30-08:00\n' +
    '• **Has Children**: No\n' +
    '• **Repeats**: FREQ=DAILY\n'
  );
});

test('get_task_by_id: an unflagged task with only a name and an ID shows Flagged: No (#140)', () => {
  const task = {
    id: 'abc123', name: 'SMOKE-140-task', note: '',
    completed: false, dropped: false, flagged: false,
    hasChildren: false, childrenCount: 0, children: [],
  };
  assert.equal(
    formatTaskInfoReply(task, undefined),
    '📋 **Task Information**\n' +
    '• **Name**: SMOKE-140-task\n' +
    '• **ID**: abc123\n' +
    '• **Flagged**: No\n' +
    '• **Has Children**: No\n'
  );
});

test('get_task_by_id: a flagged subtask keeps its parent, subtask and warning lines (#140)', () => {
  const child = (id, name, extra) => ({
    id, name, completed: false, dropped: false, flagged: false,
    hasChildren: false, childrenCount: 0, ...extra,
  });
  const task = {
    id: 'abc123', name: 'SMOKE-140-task', note: '',
    completed: false, dropped: false, flagged: true,
    parentId: 'par1', parentName: 'SMOKE-140-parent',
    hasChildren: true, childrenCount: 3,
    children: [
      child('c1', 'SMOKE-140-done', { completed: true }),
      child('c2', 'SMOKE-140-dropped', { dropped: true }),
      child('c3', 'SMOKE-140-open', { hasChildren: true, childrenCount: 2 }),
    ],
  };
  const processingErrors = { metadataErrors: 1, samples: ['SMOKE-140-open: note'] };
  assert.equal(
    formatTaskInfoReply(task, processingErrors),
    '📋 **Task Information**\n' +
    '• **Name**: SMOKE-140-task\n' +
    '• **ID**: abc123\n' +
    '• **Flagged**: Yes\n' +
    '• **Parent Task**: SMOKE-140-parent (par1)\n' +
    '• **Subtasks** (3):\n' +
    '  ✅ SMOKE-140-done [ID: c1]\n' +
    '  🗑️ SMOKE-140-dropped [ID: c2]\n' +
    '  ⚪ SMOKE-140-open (+2 more) [ID: c3]\n' +
    '\n' +
    '⚠️ **Processing Warnings**:\n' +
    "- 1 detail could not be read; affected fields may show as '-', 0, or null\n" +
    '- Samples: SMOKE-140-open: note\n' +
    '\n'
  );
});

test('get_task_by_id: an unflagged task whose subtasks could not be read says why (#140)', () => {
  const task = {
    id: 'abc123', name: 'SMOKE-140-task', note: '',
    completed: false, dropped: false, flagged: false,
    hasChildren: true, childrenCount: 2,
    childrenError: 'Error: SMOKE-140 children unreadable',
  };
  assert.equal(
    formatTaskInfoReply(task, undefined),
    '📋 **Task Information**\n' +
    '• **Name**: SMOKE-140-task\n' +
    '• **ID**: abc123\n' +
    '• **Flagged**: No\n' +
    '• **Has Children**: Yes (2 subtask(s), details unavailable — Error: SMOKE-140 children unreadable)\n'
  );
});
