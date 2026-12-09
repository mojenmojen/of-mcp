// Unit tests for src/utils/taskInfoReply.ts (#140).
//
// get_task_by_id's reply says whether the task is flagged, straight after the
// ID line, as get_project_by_id's reply does for a project. Each test writes
// the whole expected reply out, so it also pins every other line of the text
// that moved here from the handler.
//
// Dates go in as full ISO strings, the form getTaskByIdOrName.js returns, built
// from local midnight so the tests pass in any time zone and locale.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTaskInfoReply } from '../dist/test-build/taskInfoReply.mjs';

const iso = (y, m, d) => new Date(y, m, d).toISOString();
const shown = (y, m, d) => new Date(y, m, d).toLocaleDateString();

test('get_task_by_id: a flagged task shows Flagged: Yes straight after its ID (#140)', () => {
  const task = {
    id: 'abc123', name: 'SMOKE-140-task', note: 'SMOKE-140 note',
    completed: false, dropped: false, flagged: true,
    projectId: 'proj1', projectName: 'SMOKE-140-project',
    dueDate: iso(2026, 11, 1), deferDate: iso(2026, 10, 28),
    plannedDate: iso(2026, 10, 30), createdDate: iso(2026, 10, 20),
    hasChildren: false, childrenCount: 0, children: [],
    isRepeating: true, repetitionRule: 'FREQ=DAILY',
  };
  assert.equal(
    formatTaskInfoReply(task, undefined),
    '📋 **Task Information**\n' +
    '• **Name**: SMOKE-140-task\n' +
    '• **ID**: abc123\n' +
    '• **Flagged**: Yes\n' +
    '• **Note**: SMOKE-140 note\n' +
    '• **Project**: SMOKE-140-project (proj1)\n' +
    `• **Due Date**: ${shown(2026, 11, 1)}\n` +
    `• **Defer Date**: ${shown(2026, 10, 28)}\n` +
    `• **Planned Date**: ${shown(2026, 10, 30)}\n` +
    `• **Created**: ${shown(2026, 10, 20)}\n` +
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
