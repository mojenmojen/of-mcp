// OmniJS script to add a task
// This avoids AppleScript issues with ISO date parsing and special characters
// Note: parseDateStrict, buildRRule, buildRepetitionRule, resolveProjectRef and formatAmbiguousProjectError are provided by sharedUtils.js
(() => {
  try {
    const args = typeof injectedArgs !== 'undefined' ? injectedArgs : {};

    const taskName = args.name || null;
    const taskNote = args.note || null;
    const dueDate = args.dueDate || null;
    const deferDate = args.deferDate || null;
    const plannedDate = args.plannedDate || null;
    const flagged = args.flagged || false;
    const estimatedMinutes = args.estimatedMinutes || null;
    const tagNames = args.tags || [];
    const projectName = args.projectName || null;
    const projectId = args.projectId || null;
    const parentTaskId = args.parentTaskId || null;
    const parentTaskName = args.parentTaskName || null;
    const repetitionRule = args.repetitionRule || null;

    if (!taskName) {
      return JSON.stringify({
        success: false,
        error: "Task name is required"
      });
    }

    // Determine the container for the new task
    let container = null;
    let containerType = 'inbox';

    // Priority: parentTaskId > parentTaskName > projectName > inbox
    if (parentTaskId) {
      // Find parent task by ID
      const allTasks = flattenedTasks;
      for (const task of allTasks) {
        if (task.id.primaryKey === parentTaskId) {
          container = task;
          containerType = 'parentTask';
          break;
        }
      }
      if (!container) {
        return JSON.stringify({
          success: false,
          error: `Parent task not found with ID: ${parentTaskId}`
        });
      }
    } else if (parentTaskName) {
      // Find parent task by name (case-insensitive)
      const allTasks = flattenedTasks;
      const parentTaskNameLower = parentTaskName.toLowerCase();
      for (const task of allTasks) {
        if (task.name.toLowerCase() === parentTaskNameLower) {
          container = task;
          containerType = 'parentTask';
          break;
        }
      }
      if (!container) {
        return JSON.stringify({
          success: false,
          error: `Parent task not found: ${parentTaskName}`
        });
      }
    } else if (projectId || projectName) {
      // Find project by ID first (if provided), then by name
      const allProjects = flattenedProjects;

      // Try ID lookup first
      if (projectId) {
        for (const proj of allProjects) {
          if (proj.id.primaryKey === projectId) {
            container = proj;
            containerType = 'project';
            break;
          }
        }
      }

      // Fall back to name lookup if ID not found or not provided. A name
      // shared by several projects resolves to the single live one, or
      // fails closed (#149).
      if (!container && projectName) {
        const ref = resolveProjectRef(projectName, allProjects);
        if (ref.ambiguous) {
          return JSON.stringify({
            success: false,
            error: formatAmbiguousProjectError(projectName, ref.matches, 'projectId')
          });
        }
        if (ref.project) {
          container = ref.project;
          containerType = 'project';
        }
      }

      if (!container) {
        const searchRef = projectId ? `ID "${projectId}"` : `name "${projectName}"`;
        return JSON.stringify({
          success: false,
          error: `Project not found with ${searchRef}`
        });
      }
    }

    // Check every date before the task is created, so a date that names no
    // real date fails the add with nothing created (#164). The Dates parsed
    // here are the ones written below.
    const dates = {};
    for (const [argument, value] of [['dueDate', dueDate], ['deferDate', deferDate], ['plannedDate', plannedDate]]) {
      if (!value) continue;
      const date = parseDateStrict(value);
      if (!date) {
        return JSON.stringify({
          success: false,
          error: `${argument} "${value}" is not a valid date; use YYYY-MM-DD or a full ISO date`
        });
      }
      dates[argument] = date;
    }

    // Look the tags up before the task is created, reading only. Each name,
    // taken once regardless of case, gets the first tag whose name matches it
    // regardless of case. A name that matches no tag is never created: it is
    // left off the task and named in a warning (#164).
    const tagRequests = [];
    if (tagNames && tagNames.length > 0) {
      const allTags = flattenedTags;
      const seen = new Set();
      for (const tagName of tagNames) {
        const tagNameLower = tagName.toLowerCase();
        if (seen.has(tagNameLower)) continue;
        seen.add(tagNameLower);
        let found = null;
        for (const tag of allTags) {
          if (tag.name.toLowerCase() === tagNameLower) {
            found = tag;
            break;
          }
        }
        tagRequests.push({ requested: tagName, tag: found, name: found ? found.name : null });
      }
    }

    // Create the new task. A subtask is created in the inbox and then moved
    // under its parent, below: moveTasks() is the reliable way to create one.
    let newTask;
    if (containerType === 'inbox') {
      newTask = new Task(taskName, inbox.ending);
    } else if (containerType === 'parentTask') {
      newTask = new Task(taskName, inbox.ending);
    } else if (containerType === 'project') {
      newTask = new Task(taskName, container.ending);
    }

    // The task exists from here on, so nothing below may report the add as
    // failed: a caller told it failed retries it and duplicates the task
    // (#154). Each write has its own guard. A write that throws is skipped and
    // named in a warning, an argument's name also goes in notApplied, and the
    // rest still run (#164).
    const warnings = [];
    const notApplied = [];
    const attempt = (argument, write) => {
      try {
        write();
      } catch (error) {
        warnings.push(`Could not set ${argument}: ${error}`);
        notApplied.push(argument);
      }
    };

    let moveFailed = false;
    if (containerType === 'parentTask') {
      try {
        moveTasks([newTask], container);
      } catch (moveError) {
        moveFailed = true;
        warnings.push(`Could not move the task under its parent task, so it is in the inbox: ${moveError}`);
      }
    }

    if (taskNote) attempt('note', () => { newTask.note = taskNote; });
    if (dates.dueDate) attempt('dueDate', () => { newTask.dueDate = dates.dueDate; });
    if (dates.deferDate) attempt('deferDate', () => { newTask.deferDate = dates.deferDate; });
    if (dates.plannedDate) attempt('plannedDate', () => { newTask.plannedDate = dates.plannedDate; });
    if (flagged) attempt('flagged', () => { newTask.flagged = true; });
    if (estimatedMinutes) attempt('estimatedMinutes', () => { newTask.estimatedMinutes = estimatedMinutes; });

    // Tags applied, as OmniFocus names them, in the order requested
    const appliedTags = [];
    for (const request of tagRequests) {
      if (!request.tag) {
        warnings.push(`No tag named "${request.requested}", so it wasn't applied`);
        continue;
      }
      try {
        newTask.addTag(request.tag);
        appliedTags.push(request.name);
      } catch (tagError) {
        warnings.push(`Could not add tag "${request.name}": ${tagError}`);
      }
    }

    // A rule that can't be built or set leaves the task created and not
    // repeating, as #162 kept on purpose
    if (repetitionRule && repetitionRule.frequency) {
      try {
        const rruleString = buildRRule(repetitionRule);
        newTask.repetitionRule = buildRepetitionRule(rruleString, repetitionRule.repeatFrom);
      } catch (repError) {
        warnings.push(`Could not set repetition rule: ${repError}`);
      }
    }

    // Report where the task landed, read back from the created task only, so
    // the reply names where OmniFocus put it rather than what was asked for
    // (#157). The read has its own guard because the task already exists: a
    // throw reaching the outer catch would report success:false, and a caller
    // told the add failed retries it and duplicates the task (#154). On a
    // throw, location stays undefined and the reply describes what was asked,
    // unless the move under the parent failed (see the catch below).
    let location;
    try {
      const parent = newTask.parent;
      if (parent && !parent.project) {
        // A real parent task. A task at a project's top level has the
        // project's root task as its parent, and that one has .project set.
        location = { type: 'parentTask', name: parent.name, id: parent.id.primaryKey };
      } else {
        const project = newTask.containingProject;
        location = project
          ? { type: 'project', name: project.name, id: project.id.primaryKey }
          : { type: 'inbox' };
      }
    } catch (locationError) {
      console.log(`Warning: could not read the new task's location: ${locationError}`);
      // A failed move left the task in the inbox, so say so rather than let
      // the reply fall back to the parent that was asked for, which would
      // contradict the move warning.
      if (moveFailed) location = { type: 'inbox' };
    }

    // The last reads are guarded too. An ID that can't be read is left out,
    // and the reply says the ID isn't available. A rule that can't be read
    // back counts as not set, so the reply never claims one that wasn't.
    let taskId;
    try {
      taskId = newTask.id.primaryKey;
    } catch (idError) {
      console.log(`Warning: could not read the new task's ID: ${idError}`);
    }
    let name = taskName;
    try {
      name = newTask.name;
    } catch (nameError) {
      console.log(`Warning: could not read the new task's name: ${nameError}`);
    }
    let isRepeating = false;
    try {
      isRepeating = newTask.repetitionRule !== null;
    } catch (ruleError) {
      console.log(`Warning: could not read the new task's repetition rule: ${ruleError}`);
    }

    const result = {
      success: true,
      taskId: taskId,
      name: name,
      isRepeating: isRepeating,
      location: location,
      tags: appliedTags
    };
    if (warnings.length > 0) {
      result.warnings = warnings;
    }
    if (notApplied.length > 0) {
      result.notApplied = notApplied;
    }
    return JSON.stringify(result);

  } catch (error) {
    return JSON.stringify({
      success: false,
      error: `Error adding task: ${error}`
    });
  }
})();
