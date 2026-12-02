#!/usr/bin/env node
// Unit tests for the success replies of add_omnifocus_task and add_project
// (src/utils/addReply.ts). Since #164 the reply describes what OmniFocus
// applied, not what was asked for: tags from the script's result, "repeating"
// only when a rule was set, a date or the sequential note only when it was set,
// and each warning on its own line. With everything applied and no warnings,
// the reply is the one these tools gave before.
//
// Dates in the replies are written with toLocaleDateString(), as
// formatDateSafe writes them, so these tests pass in any locale.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatAddTaskReply, formatAddProjectReply } from '../dist/test-build/addReply.mjs';

const DUE = new Date(2026, 11, 1).toLocaleDateString();
const PLANNED = new Date(2026, 11, 3).toLocaleDateString();
const NO_TAG = 'No tag named "SMOKE-164-missing", so it wasn\'t applied';

// add_omnifocus_task

test('add_omnifocus_task: with everything applied and no warnings, the reply is today\'s (#164)', () => {
  const args = {
    name: 'SMOKE-164-task', dueDate: '2026-12-01', plannedDate: '2026-12-03',
    tags: ['SMOKE-164-tag', 'SMOKE-164-other'],
    repetitionRule: { frequency: 'weekly', interval: 2, repeatFrom: 'completion' },
  };
  const result = {
    success: true, taskId: 'abc123', location: { type: 'inbox' },
    tags: ['SMOKE-164-tag', 'SMOKE-164-other'], isRepeating: true,
  };
  assert.equal(
    formatAddTaskReply(args, result),
    `✅ Task "SMOKE-164-task" (id: abc123) created successfully in your inbox due on ${DUE} planned for ${PLANNED} with tags: SMOKE-164-tag, SMOKE-164-other repeating every 2 weeks (from completion).`
  );
});

test('add_omnifocus_task: a task with no optional arguments gives today\'s reply (#164)', () => {
  const args = { name: 'SMOKE-164-task', projectId: 'p1' };
  const result = {
    success: true, taskId: 'abc123', location: { type: 'project', name: 'SMOKE-164-project', id: 'p1' },
    tags: [], isRepeating: false,
  };
  assert.equal(
    formatAddTaskReply(args, result),
    '✅ Task "SMOKE-164-task" (id: abc123) created successfully in project "SMOKE-164-project" (id: p1).'
  );
});

test('add_omnifocus_task: a missing ID gives today\'s note and calls onMissingId (#164)', () => {
  let calls = 0;
  const reply = formatAddTaskReply(
    { name: 'SMOKE-164-task' },
    { success: true, location: { type: 'inbox' }, tags: [], isRepeating: false },
    () => { calls += 1; }
  );
  assert.equal(
    reply,
    '✅ Task "SMOKE-164-task" (Note: ID not available - use search to find this task) created successfully in your inbox.'
  );
  assert.equal(calls, 1);
});

test('add_omnifocus_task: lists the tags applied, not the tags asked for, and names a missing one on its own line (#164)', () => {
  const args = {
    name: 'SMOKE-164-task', dueDate: '2026-12-01',
    tags: ['smoke-164-tag', 'SMOKE-164-missing'], repetitionRule: { frequency: 'daily' },
  };
  const result = {
    success: true, taskId: 'abc123', location: { type: 'inbox' },
    tags: ['SMOKE-164-tag'], isRepeating: true, warnings: [NO_TAG],
  };
  assert.equal(
    formatAddTaskReply(args, result),
    `✅ Task "SMOKE-164-task" (id: abc123) created successfully in your inbox due on ${DUE} with tags: SMOKE-164-tag repeating daily.\n` +
    '⚠️ No tag named "SMOKE-164-missing", so it wasn\'t applied'
  );
});

test('add_omnifocus_task: says nothing about tags when none was applied (#164)', () => {
  const result = {
    success: true, taskId: 'abc123', location: { type: 'inbox' },
    tags: [], isRepeating: false, warnings: [NO_TAG],
  };
  assert.equal(
    formatAddTaskReply({ name: 'SMOKE-164-task', tags: ['SMOKE-164-missing'] }, result),
    '✅ Task "SMOKE-164-task" (id: abc123) created successfully in your inbox.\n' +
    '⚠️ No tag named "SMOKE-164-missing", so it wasn\'t applied'
  );
});

test('add_omnifocus_task: says nothing about repeating when the rule was not set (#164)', () => {
  const result = {
    success: true, taskId: 'abc123', location: { type: 'inbox' },
    tags: [], isRepeating: false, warnings: ['Could not set repetition rule: Error: rule rejected'],
  };
  assert.equal(
    formatAddTaskReply({ name: 'SMOKE-164-task', repetitionRule: { frequency: 'daily' } }, result),
    '✅ Task "SMOKE-164-task" (id: abc123) created successfully in your inbox.\n' +
    '⚠️ Could not set repetition rule: Error: rule rejected'
  );
});

test('add_omnifocus_task: leaves out the due and planned dates when neither was set, one warning per line (#164)', () => {
  const result = {
    success: true, taskId: 'abc123', location: { type: 'inbox' },
    tags: [], isRepeating: false,
    notApplied: ['dueDate', 'plannedDate'],
    warnings: ['Could not set dueDate: Error: setter rejected', 'Could not set plannedDate: Error: setter rejected'],
  };
  assert.equal(
    formatAddTaskReply({ name: 'SMOKE-164-task', dueDate: '2026-12-01', plannedDate: '2026-12-03', flagged: true }, result),
    '✅ Task "SMOKE-164-task" (id: abc123) created successfully in your inbox.\n' +
    '⚠️ Could not set dueDate: Error: setter rejected\n' +
    '⚠️ Could not set plannedDate: Error: setter rejected'
  );
});

test('add_omnifocus_task: leaves out only the planned date when only it was not set (#164)', () => {
  const result = {
    success: true, taskId: 'abc123', location: { type: 'inbox' },
    tags: [], isRepeating: false,
    notApplied: ['plannedDate'], warnings: ['Could not set plannedDate: Error: setter rejected'],
  };
  assert.equal(
    formatAddTaskReply({ name: 'SMOKE-164-task', dueDate: '2026-12-01', plannedDate: '2026-12-03' }, result),
    `✅ Task "SMOKE-164-task" (id: abc123) created successfully in your inbox due on ${DUE}.\n` +
    '⚠️ Could not set plannedDate: Error: setter rejected'
  );
});

// add_project

test('add_project: with everything applied and no warnings, the reply is today\'s (#164)', () => {
  const args = { name: 'SMOKE-164-project', dueDate: '2026-12-01', tags: ['SMOKE-164-tag'], sequential: true, folderId: 'f1' };
  const result = {
    success: true, projectId: 'abc123', location: { type: 'folder', path: 'SMOKE-164-a > SMOKE-164-b', id: 'f1' },
    tags: ['SMOKE-164-tag'],
  };
  assert.equal(
    formatAddProjectReply(args, result),
    `✅ Project "SMOKE-164-project" (id: abc123) created successfully in folder "SMOKE-164-a > SMOKE-164-b" (id: f1) due on ${DUE} with tags: SMOKE-164-tag (sequential).`
  );
});

test('add_project: a project with no optional arguments gives today\'s reply (#164)', () => {
  assert.equal(
    formatAddProjectReply({ name: 'SMOKE-164-project' }, { success: true, projectId: 'abc123', location: { type: 'root' }, tags: [] }),
    '✅ Project "SMOKE-164-project" (id: abc123) created successfully at the root level (parallel).'
  );
});

test('add_project: a missing ID gives today\'s note and calls onMissingId (#164)', () => {
  let calls = 0;
  const reply = formatAddProjectReply(
    { name: 'SMOKE-164-project' },
    { success: true, location: { type: 'root' }, tags: [] },
    () => { calls += 1; }
  );
  assert.equal(
    reply,
    '✅ Project "SMOKE-164-project" (Note: ID not available - use list_projects to find this project) created successfully at the root level (parallel).'
  );
  assert.equal(calls, 1);
});

test('add_project: lists the tags applied, not the tags asked for, and names a missing one on its own line (#164)', () => {
  const result = {
    success: true, projectId: 'abc123', location: { type: 'root' },
    tags: ['SMOKE-164-tag'], warnings: [NO_TAG],
  };
  assert.equal(
    formatAddProjectReply({ name: 'SMOKE-164-project', tags: ['smoke-164-tag', 'SMOKE-164-missing'] }, result),
    '✅ Project "SMOKE-164-project" (id: abc123) created successfully at the root level with tags: SMOKE-164-tag (parallel).\n' +
    '⚠️ No tag named "SMOKE-164-missing", so it wasn\'t applied'
  );
});

test('add_project: leaves out the due date when it was not set (#164)', () => {
  const result = {
    success: true, projectId: 'abc123', location: { type: 'root' }, tags: [],
    notApplied: ['dueDate'], warnings: ['Could not set dueDate: Error: setter rejected'],
  };
  assert.equal(
    formatAddProjectReply({ name: 'SMOKE-164-project', dueDate: '2026-12-01' }, result),
    '✅ Project "SMOKE-164-project" (id: abc123) created successfully at the root level (parallel).\n' +
    '⚠️ Could not set dueDate: Error: setter rejected'
  );
});

test('add_project: leaves out (parallel) when sequential was not set (#164)', () => {
  const result = {
    success: true, projectId: 'abc123', location: { type: 'root' }, tags: [],
    notApplied: ['sequential'], warnings: ['Could not set sequential: Error: setter rejected'],
  };
  assert.equal(
    formatAddProjectReply({ name: 'SMOKE-164-project' }, result),
    '✅ Project "SMOKE-164-project" (id: abc123) created successfully at the root level.\n' +
    '⚠️ Could not set sequential: Error: setter rejected'
  );
});
