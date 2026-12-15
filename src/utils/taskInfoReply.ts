// The text of get_task_by_id's success reply (#140).
//
// It lives here, apart from the handler, so unit tests can check the wording
// without OmniFocus: the handler calls the primitive, which runs osascript.
// TaskInfo is a type-only import, so bundling this module for the tests does
// not pull in the primitive's script-execution code.

import type { TaskInfo } from '../tools/primitives/getTaskById.js';
import { formatDateTimeSafe } from './dateUtils.js';
import { formatProcessingWarnings, ProcessingErrors } from './formatUtils.js';

export function formatTaskInfoReply(task: TaskInfo, processingErrors?: ProcessingErrors): string {
  let infoText = `📋 **Task Information**\n`;
  infoText += `• **Name**: ${task.name}\n`;
  infoText += `• **ID**: ${task.id}\n`;
  // Always shown, straight after the ID and before any note text, as
  // get_project_by_id shows a project's flag (#140).
  infoText += `• **Flagged**: ${task.flagged ? 'Yes' : 'No'}\n`;

  if (task.note) {
    infoText += `• **Note**: ${task.note}\n`;
  }

  if (task.parentId && task.parentName) {
    infoText += `• **Parent Task**: ${task.parentName} (${task.parentId})\n`;
  }

  if (task.projectId && task.projectName) {
    infoText += `• **Project**: ${task.projectName} (${task.projectId})\n`;
  }

  const dueDate = formatDateTimeSafe(task.dueDate);
  if (dueDate) {
    infoText += `• **Due Date**: ${dueDate}\n`;
  }

  const deferDate = formatDateTimeSafe(task.deferDate);
  if (deferDate) {
    infoText += `• **Defer Date**: ${deferDate}\n`;
  }

  const plannedDate = formatDateTimeSafe(task.plannedDate);
  if (plannedDate) {
    infoText += `• **Planned Date**: ${plannedDate}\n`;
  }

  const createdDate = formatDateTimeSafe(task.createdDate);
  if (createdDate) {
    infoText += `• **Created**: ${createdDate}\n`;
  }

  if (task.hasChildren) {
    if (task.children && task.children.length > 0) {
      infoText += `• **Subtasks** (${task.childrenCount}):\n`;
      for (const child of task.children) {
        const status = child.completed ? '✅' : child.dropped ? '🗑️' : '⚪';
        const hasMore = child.hasChildren ? ` (+${child.childrenCount} more)` : '';
        infoText += `  ${status} ${child.name}${hasMore} [ID: ${child.id}]\n`;
      }
    } else {
      const reason = task.childrenError ? ` — ${task.childrenError}` : '';
      infoText += `• **Has Children**: Yes (${task.childrenCount} subtask(s), details unavailable${reason})\n`;
    }
  } else {
    infoText += `• **Has Children**: No\n`;
  }

  if (task.isRepeating && task.repetitionRule) {
    infoText += `• **Repeats**: ${task.repetitionRule}\n`;
  }

  // Surface any optional-field read failures (issue #110)
  const warnings = formatProcessingWarnings(processingErrors);
  if (warnings) infoText += `\n${warnings}`;

  return infoText;
}
