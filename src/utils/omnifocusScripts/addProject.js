// OmniJS script to add a project
// This avoids AppleScript issues with ISO date parsing and special characters
// Note: parseDateStrict, resolveFolderRef, formatAmbiguousFolderError and getFolderPath are provided by sharedUtils.js
(() => {
  try {
    const args = typeof injectedArgs !== 'undefined' ? injectedArgs : {};

    const projectName = args.name || null;
    const projectNote = args.note || null;
    const dueDate = args.dueDate || null;
    const deferDate = args.deferDate || null;
    const flagged = args.flagged || false;
    const estimatedMinutes = args.estimatedMinutes || null;
    const tagNames = args.tags || [];
    const folderName = args.folderName || null;
    const folderId = args.folderId || null;
    const sequential = args.sequential || false;

    if (!projectName) {
      return JSON.stringify({
        success: false,
        error: "Project name is required"
      });
    }

    // Determine the container for the new project
    let container = null;

    if (folderId || folderName) {
      const allFolders = flattenedFolders;

      // Try ID lookup first
      if (folderId) {
        for (const folder of allFolders) {
          if (folder.id.primaryKey === folderId) {
            container = folder;
            break;
          }
        }
      }

      // Fall back to name lookup (supports "Parent > Child" paths)
      if (!container && folderName) {
        const ref = resolveFolderRef(folderName, allFolders);
        if (ref.ambiguous) {
          return JSON.stringify({
            success: false,
            error: formatAmbiguousFolderError(folderName, ref.matches, 'folderId')
          });
        }
        container = ref.folder;
      }

      if (!container) {
        const searchRef = folderId ? `ID "${folderId}"` : `name "${folderName}"`;
        return JSON.stringify({
          success: false,
          error: `Folder not found with ${searchRef}`
        });
      }
    }

    // Check every date before the project is created, so a date that names
    // no real date fails the add with nothing created (#164). The Dates
    // parsed here are the ones written below.
    const dates = {};
    for (const [argument, value] of [['dueDate', dueDate], ['deferDate', deferDate]]) {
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

    // Look the tags up before the project is created, reading only. Each
    // name, taken once regardless of case, gets the first tag whose name
    // matches it regardless of case, as addTask.js does (batchAddItems.js'
    // tag Map keeps the last match instead; out of scope in #164). A name that
    // matches no tag is never created: it is left off the project and named
    // in a warning (#164).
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

    // Create the new project
    let newProject;
    if (container) {
      newProject = new Project(projectName, container);
    } else {
      newProject = new Project(projectName);
    }

    // The project exists from here on, so nothing below may report the add
    // as failed: a caller told it failed retries it and duplicates the
    // project (#154). Each write has its own guard. A write that throws is
    // skipped and named in a warning, an argument's name also goes in
    // notApplied, and the rest still run (#164).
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

    if (projectNote) attempt('note', () => { newProject.note = projectNote; });
    if (dates.dueDate) attempt('dueDate', () => { newProject.dueDate = dates.dueDate; });
    if (dates.deferDate) attempt('deferDate', () => { newProject.deferDate = dates.deferDate; });
    if (flagged) attempt('flagged', () => { newProject.flagged = true; });
    if (estimatedMinutes) attempt('estimatedMinutes', () => { newProject.estimatedMinutes = estimatedMinutes; });
    attempt('sequential', () => { newProject.sequential = sequential; });

    // Tags applied, as OmniFocus names them, in the order requested
    const appliedTags = [];
    for (const request of tagRequests) {
      if (!request.tag) {
        warnings.push(`No tag named "${request.requested}", so it wasn't applied`);
        continue;
      }
      try {
        newProject.addTag(request.tag);
        appliedTags.push(request.name);
      } catch (tagError) {
        warnings.push(`Could not add tag "${request.name}": ${tagError}`);
      }
    }

    // Report where the project landed, read back from the created project
    // only, so the reply names where OmniFocus put it rather than what was
    // asked for (#151). The read has its own guard because the project
    // already exists: a throw reaching the outer catch would report
    // success:false, and a caller told the add failed retries it and
    // duplicates the project (#154). On a throw, location stays undefined
    // and the reply describes what was asked for.
    let location;
    try {
      const landedIn = newProject.parentFolder;
      if (landedIn) {
        // An unreadable parent chain still names the folder, by its own name
        let path;
        try {
          path = getFolderPath(landedIn);
        } catch (pathError) {
          path = landedIn.name;
        }
        location = { type: 'folder', path: path, id: landedIn.id.primaryKey };
      } else {
        location = { type: 'root' };
      }
    } catch (locationError) {
      console.log(`Warning: could not read the new project's location: ${locationError}`);
    }

    // The last reads are guarded too. An ID that can't be read is left out,
    // and the reply says the ID isn't available.
    let newProjectId;
    try {
      newProjectId = newProject.id.primaryKey;
    } catch (idError) {
      console.log(`Warning: could not read the new project's ID: ${idError}`);
    }
    let name = projectName;
    try {
      name = newProject.name;
    } catch (nameError) {
      console.log(`Warning: could not read the new project's name: ${nameError}`);
    }

    const result = {
      success: true,
      projectId: newProjectId,
      name: name,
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
      error: `Error adding project: ${error}`
    });
  }
})();
