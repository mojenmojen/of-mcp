#!/usr/bin/env node
// Script-level tests for addProject.js: it reports where the new project
// landed, by full folder path, so add_project's reply names the real location
// (#151). Runs through the shared harness (tests/helpers/omnijsHarness.mjs)
// with stand-in OmniFocus globals.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runScript, folder, TASK_STATUS, PROJECT_STATUS } from './helpers/omnijsHarness.mjs';

const clients = folder('Clients', null, 'f-clients');
const archive = folder('Archive', clients, 'f-archive');

// `landIn` (a folder, or null for the root) makes `new Project` put every
// project there, whatever was asked for, so a test can tell the read-back
// apart from the request.
function freshWorld(folders = [clients, archive], { landIn } = {}) {
  function Project(name, container) {
    this.name = name;
    this.parentFolder = (landIn !== undefined ? landIn : container) || null;
    this.id = { primaryKey: `new-${name}` };
    this.addTag = () => {};
  }
  Project.Status = PROJECT_STATUS;
  function Task() {}
  Task.Status = TASK_STATUS;
  return { flattenedFolders: folders, flattenedTags: [], Project, Task };
}

test('folderId only: reports the folder by full path, not the root (#151)', () => {
  const result = runScript('addProject.js', { name: 'New', folderId: 'f-archive' }, freshWorld());
  assert.equal(result.success, true);
  assert.deepEqual(result.location, { type: 'folder', path: 'Clients > Archive', id: 'f-archive' });
});

test('folderName only: reports the matched folder by full path', () => {
  const result = runScript('addProject.js', { name: 'New', folderName: 'archive' }, freshWorld());
  assert.deepEqual(result.location, { type: 'folder', path: 'Clients > Archive', id: 'f-archive' });
});

test('no folder: reports the root', () => {
  const result = runScript('addProject.js', { name: 'New' }, freshWorld());
  assert.deepEqual(result.location, { type: 'root' });
});

test('an unreadable parent chain still succeeds, naming the folder alone', () => {
  const broken = { name: 'Orphan', id: { primaryKey: 'f-orphan' } };
  Object.defineProperty(broken, 'parent', { get() { throw new Error('parent unreadable'); } });
  const result = runScript('addProject.js', { name: 'New', folderId: 'f-orphan' }, freshWorld([broken]));
  assert.equal(result.success, true);
  assert.deepEqual(result.location, { type: 'folder', path: 'Orphan', id: 'f-orphan' });
});

test('read-back wins: a project that lands in a different folder is reported there', () => {
  const result = runScript('addProject.js', { name: 'New', folderId: 'f-archive' }, freshWorld(undefined, { landIn: clients }));
  assert.equal(result.success, true);
  assert.deepEqual(result.location, { type: 'folder', path: 'Clients', id: 'f-clients' });
});

test('a project that lands at the root although a folder was asked for is reported at the root', () => {
  const result = runScript('addProject.js', { name: 'New', folderId: 'f-archive' }, freshWorld(undefined, { landIn: null }));
  assert.equal(result.success, true);
  assert.deepEqual(result.location, { type: 'root' });
});

test('an unreadable location still reports success, with no location (#154)', () => {
  // The project already exists by the time its folder is read, so a failure
  // here must not be reported: a caller told "failed" retries and duplicates it.
  const world = freshWorld();
  const RealProject = world.Project;
  world.Project = function (name, container) {
    const project = new RealProject(name, container);
    Object.defineProperty(project, 'parentFolder', {
      get() { throw new Error('parentFolder unreadable'); },
    });
    return project;
  };
  world.Project.Status = PROJECT_STATUS;
  const result = runScript('addProject.js', { name: 'New', folderId: 'f-archive' }, world);
  assert.equal(result.success, true);
  assert.equal(result.projectId, 'new-New');
  assert.equal(result.location, undefined);
});

// #164: the result says what was applied. Tags match regardless of case and a
// name that matches no tag is named in a warning; a date that names no real
// date fails the add before anything is created; and once the project exists,
// a write that throws is skipped and named, and the add still succeeds.

// A stand-in world that records each project `new Project` makes, with the
// tags added to it. It has one tag, spelled SMOKE-164-Tag. `rejectSetterOf`
// names a property whose setter throws on every new project, as OmniFocus
// might reject a write.
function recordingWorld({ rejectSetterOf } = {}) {
  const created = [];
  const tag = { name: 'SMOKE-164-Tag', id: { primaryKey: 'tag-1' } };
  function Project(name, container) {
    this.name = name;
    this.parentFolder = container || null;
    this.id = { primaryKey: `new-${name}` };
    this.addedTags = [];
    this.addTag = (t) => { this.addedTags.push(t); };
    if (rejectSetterOf) {
      Object.defineProperty(this, rejectSetterOf, { set() { throw new Error('setter rejected'); } });
    }
    created.push(this);
  }
  Project.Status = PROJECT_STATUS;
  function Task() {}
  Task.Status = TASK_STATUS;
  return { created, tag, globals: { flattenedFolders: [], flattenedTags: [tag], Project, Task } };
}

test('tags: an existing tag in another case is applied as OmniFocus spells it, and a missing one is named (#164)', () => {
  const world = recordingWorld();
  const result = runScript('addProject.js',
    { name: 'SMOKE-164-project', tags: ['smoke-164-tag', 'SMOKE-164-missing'] }, world.globals);
  assert.equal(result.success, true);
  assert.equal(world.created.length, 1);
  assert.deepEqual(world.created[0].addedTags, [world.tag]);
  assert.deepEqual(result.tags, ['SMOKE-164-Tag']);
  assert.deepEqual(result.warnings, ['No tag named "SMOKE-164-missing", so it wasn\'t applied']);
});

test('a dueDate that gives an Invalid Date fails the add and creates no project (#164)', () => {
  const world = recordingWorld();
  const result = runScript('addProject.js', { name: 'SMOKE-164-project', dueDate: 'next tuesday' }, world.globals);
  assert.equal(result.success, false);
  assert.equal(result.error, 'dueDate "next tuesday" is not a valid date; use YYYY-MM-DD or a full ISO date');
  assert.equal(world.created.length, 0);
});

test('a deferDate that is no calendar day fails the add and creates no project (#164)', () => {
  const world = recordingWorld();
  const result = runScript('addProject.js', { name: 'SMOKE-164-project', deferDate: '2026-13-45' }, world.globals);
  assert.equal(result.success, false);
  assert.equal(result.error, 'deferDate "2026-13-45" is not a valid date; use YYYY-MM-DD or a full ISO date');
  assert.equal(world.created.length, 0);
});

test('a write that throws once the project exists is skipped and named, and a later write still lands (#164)', () => {
  const world = recordingWorld({ rejectSetterOf: 'dueDate' });
  const result = runScript('addProject.js',
    { name: 'SMOKE-164-project', dueDate: '2026-12-01', flagged: true }, world.globals);
  assert.equal(result.success, true);
  assert.equal(result.projectId, 'new-SMOKE-164-project');
  assert.deepEqual(result.warnings, ['Could not set dueDate: Error: setter rejected']);
  assert.deepEqual(result.notApplied, ['dueDate']);
  assert.equal(world.created.length, 1);
  assert.equal(world.created[0].flagged, true);
});
