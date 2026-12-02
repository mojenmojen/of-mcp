// The success replies of add_omnifocus_task and add_project. Pure, so it is
// unit-tested.
//
// A reply describes what OmniFocus applied, from the script's result, not
// what was asked for (#164): the tags it lists are the ones applied, as
// OmniFocus names them; "repeating" appears only when a rule was set; a date,
// or add_project's sequential or parallel note, appears only when its write
// didn't fail; and each warning follows on its own line. With every argument
// applied and no warnings, the reply reads as it did before #164.

import { formatDateSafe } from './dateUtils.js';
import { describeTaskLocation, TaskLocation, TaskLocationArgs } from './taskLocation.js';
import { describeProjectLocation, ProjectLocation, ProjectLocationArgs } from './projectLocation.js';

export interface AddTaskReplyArgs extends TaskLocationArgs {
  name: string;
  dueDate?: string;
  plannedDate?: string;
  repetitionRule?: {
    frequency: string;
    interval?: number;
    repeatFrom?: string;
  };
}

// What addTask.js reported for a task it created
export interface AddTaskOutcome {
  taskId?: string;
  location?: TaskLocation;
  tags?: string[];
  isRepeating?: boolean;
  warnings?: string[];
  notApplied?: string[];
}

export interface AddProjectReplyArgs extends ProjectLocationArgs {
  name: string;
  dueDate?: string;
  sequential?: boolean;
}

// What addProject.js reported for a project it created
export interface AddProjectOutcome {
  projectId?: string;
  location?: ProjectLocation;
  tags?: string[];
  warnings?: string[];
  notApplied?: string[];
}

function tagText(applied: string[] | undefined): string {
  return applied && applied.length > 0 ? ` with tags: ${applied.join(', ')}` : '';
}

// " due on 12/1/2026", or "" when the date wasn't given, can't be formatted,
// or wasn't set
function dateText(label: string, dateString: string | undefined, argument: string, notApplied: string[] | undefined): string {
  if (notApplied && notApplied.includes(argument)) {
    return '';
  }
  const formatted = formatDateSafe(dateString);
  return formatted ? ` ${label} ${formatted}` : '';
}

function warningLines(warnings: string[] | undefined): string {
  return (warnings || []).map((warning) => `\n⚠️ ${warning}`).join('');
}

/**
 * The reply add_omnifocus_task gives when the task was created.
 * @param onMissingId - Called when the result carries no task ID, so the
 *   handler can log it; the reply then says the ID isn't available.
 */
export function formatAddTaskReply(
  args: AddTaskReplyArgs,
  result: AddTaskOutcome,
  onMissingId: () => void = () => {}
): string {
  const locationText = describeTaskLocation(result.location, args);
  const dueDateText = dateText('due on', args.dueDate, 'dueDate', result.notApplied);
  const plannedDateText = dateText('planned for', args.plannedDate, 'plannedDate', result.notApplied);

  let repeatText = '';
  if (result.isRepeating === true && args.repetitionRule) {
    const freq = args.repetitionRule.frequency;
    const interval = args.repetitionRule.interval || 1;
    repeatText = interval > 1 ? ` repeating every ${interval} ${freq.replace('ly', '')}s` : ` repeating ${freq}`;
    if (args.repetitionRule.repeatFrom === 'completion') {
      repeatText += ' (from completion)';
    }
  }

  // Include the task ID so callers can reference it
  let idText: string;
  if (result.taskId) {
    idText = ` (id: ${result.taskId})`;
  } else {
    onMissingId();
    idText = ' (Note: ID not available - use search to find this task)';
  }

  return `✅ Task "${args.name}"${idText} created successfully ${locationText}${dueDateText}${plannedDateText}${tagText(result.tags)}${repeatText}.` +
    warningLines(result.warnings);
}

/**
 * The reply add_project gives when the project was created.
 * @param onMissingId - Called when the result carries no project ID, so the
 *   handler can log it; the reply then says the ID isn't available.
 */
export function formatAddProjectReply(
  args: AddProjectReplyArgs,
  result: AddProjectOutcome,
  onMissingId: () => void = () => {}
): string {
  const locationText = describeProjectLocation(result.location, args);
  const dueDateText = dateText('due on', args.dueDate, 'dueDate', result.notApplied);

  let sequentialText = '';
  if (!(result.notApplied && result.notApplied.includes('sequential'))) {
    sequentialText = args.sequential ? ' (sequential)' : ' (parallel)';
  }

  // Include the project ID so callers can reference it
  let idText: string;
  if (result.projectId) {
    idText = ` (id: ${result.projectId})`;
  } else {
    onMissingId();
    idText = ' (Note: ID not available - use list_projects to find this project)';
  }

  return `✅ Project "${args.name}"${idText} created successfully ${locationText}${dueDateText}${tagText(result.tags)}${sequentialText}.` +
    warningLines(result.warnings);
}
