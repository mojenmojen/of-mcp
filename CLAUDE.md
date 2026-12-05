# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build and Development Commands

```bash
# Build the project
npm run build

# Start development (watch mode)
npm run dev

# Start the server
npm run start

# Run the automated unit tests
# (esbuild-bundles the pure modules under test, then runs node:test; no tsc
#  build or OmniFocus needed)
npm test

# OmniFocus integration scripts (tests/test-*.mjs) still require manual runs
# against a live OmniFocus, e.g.:
node tests/test-review-feature.mjs
```

The build process compiles TypeScript to JavaScript and copies OmniJS script files to the dist directory.

## Architecture Overview

This is an enhanced Model Context Protocol (MCP) server that provides AI assistants with comprehensive OmniFocus task management capabilities through AppleScript and OmniJS integration.

### Core Architecture

**MCP Server Entry Point**: `src/server.ts`
- Registers 31 tools for OmniFocus operations
- Uses `@modelcontextprotocol/sdk` for MCP protocol handling
- Supports both individual and batch operations (with true batching for 9-12x performance)

**Tool Organization**: 
- `src/tools/definitions/` - MCP tool definitions with schemas and handlers
- `src/tools/primitives/` - Core implementation functions
- Tools mirror each other between definitions (MCP interface) and primitives (implementation)

**Script Execution Architecture**:
- `src/utils/scriptExecution.ts` - Executes OmniJS scripts within OmniFocus
- `src/utils/omnifocusScripts/` - Collection of .js files containing OmniJS code
- `src/utils/applescriptUtils.ts` - AppleScript string escaping and JSON handling utilities

### Key Components

**Perspective Engine** (`src/utils/perspectiveEngine.ts`):
- Advanced filtering system beyond native OmniFocus capabilities
- Supports complex queries combining status, dates, estimates, tags, and projects

**Custom Perspective Support**:
- Native integration with OmniFocus `Perspective.Custom` API
- Hierarchical task display with tree visualization
- Tools: `listCustomPerspectives`, `getCustomPerspectiveTasks`

### Tool Categories

1. **Task Management**: `add_omnifocus_task`, `edit_item`, `remove_item`, `get_task_by_id`, `search_tasks`
2. **Project Management**: `add_project`, `list_projects`, `get_project_by_id`, `duplicate_project`
3. **Folder Management**: `add_folder`, `get_folder_by_id`
4. **Tag Management**: `list_tags`, `edit_tag`
5. **Batch Operations**: `batch_add_items`, `batch_edit_items`, `batch_remove_items`, `batch_filter_tasks` (true batching - 9-12x faster)
6. **Built-in Perspectives**: `get_inbox_tasks`, `get_flagged_tasks`, `get_forecast_tasks`, `get_tasks_by_tag`
7. **Advanced Filtering**: `filter_tasks` (most powerful filtering engine)
8. **Custom Perspectives**: `list_custom_perspectives`, `get_custom_perspective_tasks`
9. **Review Workflow**: `get_projects_for_review`, `batch_mark_reviewed`
10. **Analytics**: `get_today_completed_tasks`, `get_completion_stats`
11. **Utility**: `get_server_version`, `diagnose_connection`, `get_system_health`

## Development Notes

**macOS-Only**: This project requires macOS and OmniFocus 3+ to function. OmniFocus Pro is required for custom perspective features.

**Script Execution Pattern**:
- OmniJS scripts (.js files) contain the actual OmniFocus automation logic
- TypeScript functions execute these scripts via `executeOmniFocusScript()`
- Results are parsed as JSON and returned through MCP protocol

**Error Handling**: AppleScript execution errors are caught and propagated through the MCP protocol with descriptive error messages. `executeOmniFocusScript` throws an `OmniFocusError`, which is a real `Error` carrying the structured fields, so the usual `error instanceof Error ? error.message : String(error)` unwrapping in tool handlers shows the message rather than `[object Object]` (#152).

**Retry policy** (`src/utils/retryPolicy.ts`): killing the `osascript` subprocess does not cancel the script running inside OmniFocus, so retrying a timed-out write lands it again — one `add_folder` call once produced four folders (#154). Both questions below are asked of **any failure raised after the child process was started**, not just of a timeout: `executeOmniFocusScript` sets a `dispatched` flag immediately before `execAsync`, and passes it to both functions. A script that exits 0 with unparseable stdout has already written; keying on the error's type would report that as a clean failure and invite the caller to run it again.

Two separate questions decide what happens then, and conflating them is a bug: `isRetrySafeScript()` asks whether the script may be run again, `mayHaveWritten()` asks whether it could have changed anything. A read can answer no to the first (`diagnoseConnection`, `getCustomPerspectiveTasks`) without being a write, and must not be described to the user as a change that may have landed.

**Add every new OmniJS script to `READ_SCRIPTS` or `WRITE_SCRIPTS`**, and never make a write retryable. An unclassified script is treated as unsafe to repeat and as having possibly written, which fails in the harmless direction. A read that must not be repeated — because it changes app state, like `getCustomPerspectiveTasks` toggling `document.focus`, or because repeating it defeats its purpose, like `diagnoseConnection` — goes in `NOT_REPEATABLE_READS` as well, with its reason written next to it. That set is typed against the read list, so a misspelled entry is a compile error rather than a silent no-op.

`tests/retryPolicy.test.mjs` fails if a script file is left unclassified, if an entry has no file, or if anything in the retry-safe set looks like a mutation. That last check is a heuristic: it matches constructor and method mutations (`new Folder(`, `deleteObject`, `markComplete`, …) and **does not** detect a write made by plain property assignment — `editTag.js` writes that way and matches nothing. Classify deliberately; the test only catches the obvious mistake.

**Subtask Support**: Enhanced with hierarchical task relationships using `parentTaskName` or `parentTaskId` parameters.

**Testing**: `npm test` runs the automated suite, which needs no OmniFocus: unit tests for the pure TypeScript utilities and for `lib/sharedUtils.js`, and script-level tests that run the OmniJS scripts in `node:vm` with stand-in OmniFocus globals (shared harness: `tests/helpers/omnijsHarness.mjs`). Live OmniFocus behaviour still needs the manual `tests/test-*.mjs` runs.

**TypeScript is capped at `~5.6.3`** (#136). TypeScript 5.8.3 and 5.9.3 run out of memory type-checking this project against MCP SDK 1.25.2, so `npm run build` never finishes on them. `tests/toolchain.test.mjs` fails if the cap, or the lockfile's resolved version, moves off 5.6. Raise the cap only after `npx tsc --noEmit` finishes on the new version, and update that test in the same change. The SDK's types are part of the trigger, because 5.8.3 checks the same code cleanly against SDK 1.17.0. So the same test pins the lockfile's `@modelcontextprotocol/sdk` to 1.25.x: an SDK bump fails `npm test` until `npx tsc --noEmit` has finished on the new version and `SDK_LOCKED` is updated.

## Performance Guidelines

See `docs/PERFORMANCE_AND_PATTERNS.md` for comprehensive documentation. Key rules:

**Avoid `whose()` for complex queries** - Use manual iteration instead:
```javascript
// BAD (25+ seconds)
doc.flattenedTasks.whose({completed: false, dueDate: {">": start}})

// GOOD (sub-second)
flattenedTasks.filter(t => !t.completed && t.dueDate > start)
```

**Use pure OmniJS for bulk operations** - 13-67x faster than JXA:
```javascript
app.evaluateJavascript(`(() => {
  // All logic in OmniJS context
  return JSON.stringify(flattenedTasks.map(t => ({...})));
})()`)
```

**Shared utilities** - `lib/sharedUtils.js` is auto-injected into scripts at runtime. Available functions:
- `parseLocalDate(dateStr)` - Parse dates as local time
- `parseDateStrict(dateStr)` - Parse a date argument strictly (#164): a `Date`, or `null` when it names no real date (a bare `YYYY-MM-DD` that isn't a calendar day, or any other string that gives an Invalid Date). The add scripts (`addTask.js`, `addProject.js`, `batchAddItems.js`) check every date with it before creating anything; `parseLocalDate` stays lenient for the other scripts (#133)
- `buildRRule(rule)` - Build iCal RRULE strings
- `buildRepetitionRule(rruleString, repeatFrom)` - The one place a `Task.RepetitionRule` is built. `"due"` or no `repeatFrom` gives a fixed schedule based on the due date, never the DueDate repetition method, which OmniFocus stores as "due again after completion" (#162); `"completion"` gives the DeferUntilDate method
- `resolveFolderRef(folderName, allFolders)` - Resolve a folder by name or "Parent > Child" path; returns `{ folder, matches, ambiguous }` so callers can fail closed on duplicates
- `formatAmbiguousFolderError(folderName, matches, idParam)` - The one error message for an ambiguous folder name; `idParam` is the calling tool's folder-ID parameter
- `getFolderPath(folder)` - A folder's full "Parent > Child" path; throws if the parent chain can't be read
- `resolveProjectRef(projectName, projects)` - Resolve a project by name under the duplicate-name rule (#149): a unique name as is; among several, the single Active or OnHold one outside a dropped folder; otherwise `ambiguous`. Returns `{ project, matches, ambiguous }`. Status and folders are read only when two or more match. Every lookup that picks a single project by name uses it; `batch_filter_tasks`' `projectNames` filter deliberately takes every project of the name instead
- `formatAmbiguousProjectError(projectName, matches, idParam)` - The one error message for an ambiguous project name, listing each candidate's folder path, ID and status; `idParam` is the calling tool's project-ID parameter

**Bridge-only operations** - These require `evaluateJavascript()`:
- Tag assignment
- Repetition rules (`Task.RepetitionRule`)
- Planned date setting
- Moving tasks between projects

**Version Management**:
- **IMPORTANT**: Bump the version in `package.json` every time code changes are made
- **IMPORTANT**: Update `README.md` when adding new tools or features
- **IMPORTANT**: Update `docs/WHATS_NEW.md` with user-facing changes (this document helps AI assistants understand new capabilities)
- The version in `src/server.ts` is read automatically from `package.json` (single source of truth)
- Use semantic versioning: patch (x.x.X) for fixes, minor (x.X.0) for new features, major (X.0.0) for breaking changes
- The `get_server_version` tool allows verifying which version is running in a Claude session

## Roadmap and decisions

Project knowledge lives in the repository and on GitHub, where every Mac and every session sees it. Claude Code's memory stays on one Mac, so keep it for the maintainer's working preferences, and for what concerns only their own tools, Macs and OmniFocus data, which this public repository must not hold. Where memory disagrees with the repository or #179, the repository and #179 are right.

- **Roadmap.** The order of open work is the pinned Roadmap issue, #179. When an item ships, or the maintainer decides something about one, edit #179's body to match and say so in your reply; you needn't ask first. Only the maintainer decides the order: record their changes in #179, and list a new issue under "Filed, not yet placed" until they place it.
- **Decisions not to build.** When the maintainer decides not to build something, file an issue, or use the one already open, with the reason, close it as not planned, and list it under "Decided not to build" in #179. Before proposing a feature, search the closed issues, and don't propose a closed one again unless something it rested on has changed.
- **Design decisions.** An issue's body and its PR's "Choices made" section hold a feature's decisions and their reasons. Older work has them in its PR body and in `docs/superpowers/plans/`. Read them before changing that feature.
- **Platform findings.** What OmniFocus, OmniJS and JXA turned out to do goes in `docs/PERFORMANCE_AND_PATTERNS.md` § Platform findings (of-mcp), a section kept apart from the file's material from other projects. Add to it in the branch of the work that found it, and name the addition in the PR body.
- **Before filing or posting.** Search open and closed issues, and the comments on the issue in question, for the same finding, and add to what is there rather than filing it again.

## Public repository and merging

- **No real OmniFocus names, in any session.** This repository is public. Never put a real OmniFocus project, folder, task or tag name in anything published: code, tests, docs, commit messages, issues, PRs or their comments. Counts are fine. Use placeholders such as `<a folder>` or `SMOKE-<N>-project`. Before committing, pushing or posting, scan the text, ignoring case (`grep -qiE`), for every real OmniFocus name this session has seen, and gate the commit, push or post on the scan with `&&`, never a newline, so that a hit stops it. When a hit is only part of an ordinary word, such as a short name inside an identifier, check it by eye, then scan again without that name. A session that has seen none checks instead that every item name in the text is a placeholder or a `SMOKE-` name. Git history keeps every pushed commit, and GitHub keeps the edit history of every body and comment, so a name once pushed or posted can't be fully withdrawn.
- **Absolute paths are fine.** A path to the maintainer's checkout in a committed doc, such as a smoke test's setup, needs no cleanup and isn't a review finding. Host and session labels still stay out, as real item names do.
- **Merging a PR that isn't agent work.** `main` requires one approving review, which the maintainer can't give their own PR. So merge, only when the maintainer asks, with `gh pr merge <PR> --merge --admin --delete-branch --match-head-commit <SHA> --repo mojenmojen/of-mcp`, where `<SHA>` is the full hash of the head the maintainer reviewed. Afterwards, whether or not `gh` reports an error, check `gh pr view <PR> --json state`. If it shows `MERGED`, check `git ls-remote --heads origin <branch>`, and delete the branch by hand if it is still listed; a fork's branch is never deleted from here. If it doesn't show `MERGED`, don't run the merge again: stop and tell the maintainer.
- **A contributor's PR from a fork.** Review it with `/code-review`, and post the review only when the maintainer asks, as a "Comment" review (`event: "COMMENT"`), never "Request changes". Keep the tone warm: lead with what the PR does well and with evidence that the fix works, and frame findings as completing the contributor's own design. File a bug outside the PR's scope as the maintainer's own issue, rather than adding it to the contributor's work. Post with `gh api repos/mojenmojen/of-mcp/pulls/<PR>/reviews --method POST --input <file>`, building the file with `jq --rawfile`. A fix that is one contiguous change with no design choice can go in as a suggestion block, in an inline comment in the payload's `comments` array, anchored with `line` (and `start_line` for more than one line) and `side: "RIGHT"`; a suggestion block in the review's body shows as plain text. Otherwise put a code block in the review's body. To finish a stalled one, push fixups to its branch only when the maintainer asks. That works while `gh pr view <PR> --json maintainerCanModify` is true. Its fork's branch can't be deleted from here, and the 404 that comes back is harmless. The merge keeps the contributor as author.

## Agent work

These are the mechanics for an agent working on an of-mcp issue that the maintainer has approved for agent work. They apply only under the agent-work exception in the maintainer's own instructions, which holds the approval rule. Where that exception doesn't exist or doesn't cover the work, the usual rules apply, including that commits, pushes and pull requests happen only when the maintainer asks.

- Work in your own worktree named `issue-<N>`, branched from `origin/main`. The worktree tool names its branch `worktree-issue-<N>`; keep that name. Keep the worktree until the PR merges, so you can push fixes that answer the maintainer's review. If your session ends before the merge, leave the worktree and branch as they are; another session works on them only after the maintainer approves that in chat.
- Install dependencies in the worktree with `npm ci`, never `npm install`, so the lockfile's TypeScript and SDK versions stay as they are (see the TypeScript cap above).
- Never run `npm` or a build in the main checkout, and never pull, fast-forward or switch branches there; that stays the maintainer's call, apart from the steps that put a merged change live (below) when the maintainer asks for them. The running server reads its OmniJS scripts from the main checkout's `dist/` on every call, so a build there changes the live server at once.
- Write tests first wherever the logic can be tested without OmniFocus: unit tests, or script-level tests through `tests/helpers/omnijsHarness.mjs`. A test that `/code-review` asks for after the change, for behaviour the change already has, can't be seen failing without undoing the change, so it is exempt; list each one in the PR body. A fix the review asks for is test-first like any other change.
- Never reach the maintainer's OmniFocus unless they ask in chat for the PR's live checks. Then run only those checks. First check that the worktree is clean and that its HEAD is the PR's pushed head (`git rev-parse HEAD` equals `gh pr view <PR> --json headRefOid`); if not, stop and tell the maintainer. Then run `npm run build` in the worktree. Make the calls through a throwaway stdio harness that starts your worktree's own `dist/server.js`, never the configured server, set up as in `docs/test-plans/issue-132-ambiguous-folder-smoke-test.md`, never committed and deleted afterwards. The first call is `get_server_version`, which must show the version in the worktree's `package.json`, a `build.commit` equal to `git rev-parse --short HEAD`, `build.dirty: false` and `build.buildStale: false`. Run `osascript` only where a step lists it, for setup, read-back or cleanup that no of-mcp tool can do. Before setup, run the steps' count of items whose names start `SMOKE-<N>-`; if it finds any, stop and tell the maintainer. After cleanup, run the same count again; it must find none. Post each step's result in a comment on the PR. Otherwise don't call the of-mcp MCP tools, run `osascript`, or start a built server, apart from the `get_server_version` call in the steps that put a merged change live. Live checks go in the PR body as steps for the maintainer, using disposable items whose names start `SMOKE-<N>-`. They say which steps use `osascript` and whether those commands have been run before. They include one count command, covering every kind of item the steps create (such as projects, folders, tasks anywhere in the database, and tags), for use before setup and after cleanup. They say how to remove everything afterwards. They run only when the maintainer asks in chat.
- This repository is public. Never put a real OmniFocus project, folder, task or tag name in code, tests, commit messages, the PR or its comments. Use placeholders such as `SMOKE-<N>-project`. Before posting a live-check result, check that it names no item other than `SMOKE-<N>-` ones, and replace any other name with a placeholder.
- You may run a throwaway script outside the repository to check how a Node or JavaScript API behaves, as long as it never reaches OmniFocus. Say in the PR body what each one checked and what it found.
- Set the version in `package.json` and `package-lock.json`, and add the `docs/WHATS_NEW.md` entry, in the PR itself, using the bump the issue states. If the issue doesn't state one, or the work's scope changed, propose one in the PR body and add it only once the maintainer has decided. For agent PRs this replaces the bump-on-every-change rule under Version Management. README changes for new tools or parameters go in the PR as usual.
- Before the PR, run `git add -N` on every new file, so the review's diff includes it, then run one `/code-review high` on the uncommitted change and apply the fixes you agree with. Then run `npm test` and `npm run build` on the final state of the branch; both must pass. Commit only after that. One commit is enough; use more only when they make the PR easier to review. Answer the maintainer's review with new commits on top; never amend or force-push. Before every later push, including review fixes and the version commit, run `npm test` and `npm run build` again on the branch as it will be pushed, and update the PR body to match. No second `/code-review` unless the maintainer asks.
- Open a draft PR saying "Closes #N", titled with the issue's title unless the work's scope changed. Give it sections for what changed, choices made, review findings not fixed, anything in these rules that was unclear or that you had to guess, the live checks for the maintainer, and, if the bump differs from the issue's, the bump you propose.
- If the version bump isn't on the branch yet, commit and push it first, with the checks for later pushes. If it hasn't been decided, ask the maintainer before merging. If the PR lists live checks, merge only after they have passed on the branch's current head, or after the maintainer says in chat to merge without them. When the maintainer asks in chat for the merge, by saying "merge" or yes to your offer to merge that PR, mark the PR ready (`gh pr ready <PR>`) and merge it with `gh pr merge <PR> --merge --admin --delete-branch --match-head-commit <SHA> --repo mojenmojen/of-mcp`, where `<PR>` is the pull request's number and `<N>` stays the issue's. `--admin` is needed because `main` requires a review the maintainer can't give their own PR. `--repo` keeps `gh` from touching the branch locally, where your worktree has it checked out. `<SHA>` is the full hash of the last commit you pushed. If `gh` refuses the merge, stop and tell the maintainer. Then check that `git ls-remote --heads origin worktree-issue-<N>` prints nothing, and delete the remote branch by hand if it doesn't. Then check that nothing is left unmerged: `gh pr view <PR> --json state,headRefOid` shows `MERGED` with a `headRefOid` equal to `git rev-parse HEAD`, and `git status --short` prints nothing. If either check fails, keep the worktree and branch and tell the maintainer. Otherwise remove your worktree and its local branch. The maintainer's merge ask and the passing checks are the confirmation the worktree tool asks for, so call ExitWorktree with action remove and `discard_changes: true`. It may say it discarded commits even though they are merged on GitHub; that is expected. In a session that didn't create the worktree, use `git worktree remove` and `git branch -D worktree-issue-<N>` instead.
- After the merge, end with the steps that put the change live, and run them only when the maintainer asks in chat. When listing them, say that from `npm ci` until the reconnect, of-mcp shouldn't be used in any other session. Run them from a session whose working directory is the main checkout (the first path `git worktree list` prints). A session still isolated in a worktree is refused git commands there, so if yours is, ask the maintainer to run them from a fresh session started in the main checkout. Check that `git status --short` prints nothing and the branch is `main`. Run `git pull --ff-only`, which must succeed, and check that the merge commit (`gh pr view <PR> --json mergeCommit`) is now in `main`'s history (`git merge-base --is-ancestor <merge commit> HEAD`). Then run `npm ci` and `npm run build`, which must both pass. If any of these fails, stop and tell the maintainer. Then ask the maintainer to reconnect the server straight away, because the running server reads the new OmniJS scripts at once but keeps its old TypeScript layer until it restarts, and to reconnect any other open session that uses of-mcp. After they say they have reconnected, call `get_server_version` and check that it shows the version in `package.json`, a `build.commit` equal to `git rev-parse --short HEAD` in the main checkout, and `build.buildStale: false`. That call is the only of-mcp tool these steps use. If the PR changed only files the server doesn't use, such as `CLAUDE.md`, `.gitignore` or files under `docs/`, the status and branch checks, the pull and the history check are the only steps. If the maintainer runs of-mcp on a second Mac too, then after the steps above, repeat them on that Mac over SSH, at the host the maintainer's own instructions name, in the checkout at the same path: the status and branch checks, the pull, the history check, and `npm ci` and `npm run build` unless the PR changed only files the server doesn't use. Run them through `zsh -lic`, so they use the same Node as the server there; a non-interactive SSH shell can find a different one. Then, unless the PR changed only files the server doesn't use, ask the maintainer to reconnect every session there that uses of-mcp, and check that every running `dist/server.js` process there started after its `dist/build-info.json` was written, naming the session of any that didn't. That check stands in for `get_server_version`, because a session can't call the other Mac's server and `buildStale` misses most rebuilds (#177). If the other Mac can't be reached, say so and leave its steps to the maintainer.
- Work on one agent issue at a time. Before you start, check that no open PR other than your own issue's has a branch named `worktree-issue-*` (`gh pr list --repo mojenmojen/of-mcp --state open --json number,headRefName`); if one has, tell the maintainer and don't start. Each agent PR ends up changing the version in `package.json`, `package-lock.json` and `docs/WHATS_NEW.md`, so two open at once would conflict.
