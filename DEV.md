# Developer Guide: Precision Deadlines

This module implements time-aware recurring tasks using a stateless, cycle-based approach.

## Implementation Details

### 1. Metadata Parsing
The `#due/` tag is parsed via the `due` middleware. It supports:
- `#due/day` $\rightarrow$ Deadline is set to the end of that day.
- `#due/day HH:mm` $\rightarrow$ Deadline is set to the specific timestamp.

### 2. Effective Status Logic
We use an "Effective Status" concept to avoid destructive file edits. Instead of physically changing a task from `done` to `todo`, we calculate its status dynamically:

- **`done`**: Task is marked `done` and the completion timestamp is within the current cycle.
- **`stale`**: Task is marked `done` but the completion timestamp belongs to a previous cycle.
- **`missed`**: Task is not `done` and the current time has passed the deadline.
- **`doing`/`todo`**: Task is active within its current window.

### 3. The Audit Loop
The `auditTasks` utility is called during the task watch cycle. It:
1. Identifies `missed` or `stale` tasks.
2. Logs a `missed_deadline` entry to the history for `missed` tasks.
3. Resets the task status to `doing` to prepare for the next cycle.

## Testing
Tests for this logic are located in `codebase/tests/due.test.ts`.
