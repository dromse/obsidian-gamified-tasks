# Developer Guide: Repeating Tasks and Deadlines

All repeating tasks run through one engine in `src/utils/deadline.ts`:
- `#every/` gives the period and interval;
- `#due/` gives the deadline within each period;
- without `#due/`, the deadline is the end of the period.

The UI is `RepeatEditor`; the rest is in this module.

## 0. Changes to released `#every/` behaviour (for the maintainer)
This branch changes how released `#every/` tasks behave:

| | Before (released) | After |
|---|---|---|
| Meaning | show again N days or weeks **after a history row** with the task's text | one cycle per calendar period (day, week, month), N periods apart |
| Example: `#every/week`, done on Saturday | comes back the following Saturday | comes back when the next week starts (Sunday or Monday, per locale) |
| Units | `Nday`, `Nweek` | `Nday`, `Nweek`, `Nmonth` |
| How a completion is found | a history row titled like the task, which exists only for tasks with a difficulty | the completion stamp, then the latest history row as a fallback |
| Tasks without a difficulty | no history row, so the task always shows and is unchecked whenever it shows | work normally (stamp) |
| Reset | `resetRecurringTask` (removed); counter set to 0 only when done or goal-less | `auditTasks`; at a new cycle the counter keeps only the steps made since the latest deadline; bindings left alone as before (section 7) |
| History | completion rows only (`parseHistory` needs `YYYY-MM-DD HH:mm`, unchanged) | also `deadline_tracked` / `deadline_met` / `missed_deadline` rows (change 0 unless the task has `#penalty`) |

Other changes:
- **`#every/day` changes very little:** it already behaved like a calendar day, because the old check looked at today's history rows.
- **`#every/` values are normalized** when valid (`1Week` becomes `week`). Unknown values (`#every/fortnight`) are kept as written; the task doesn't repeat, and the editor flags the value.
- **Removed:** `resetRecurringTask` (`useEditTasks`), and `getAmountOfPastDays` and `generatePastDaysArray` (`utils/date.ts`), which became unused. `EveryEditor` and `DueEditor` are replaced by `RepeatEditor`.

## 1. Syntax and parsing

```
every := [N] ("day" | "week" | "month")            N >= 1
due   := HHmm                                       with day periods
       | weekday ["/" HHmm]                         with week periods
       | (1..31 | "end") ["/" HHmm]                 with month periods
```

- `parseEvery`, `formatEvery`, `parseDue(unit, due)` and `formatDue(unit, within)` handle each tag. `normalizeDue(due, every)` validates a `due` value against the period and returns its canonical form.
- `parseSchedule(every, due)` and `getSchedule(task)` combine them into a `Schedule`. Without `due`, the deadline is the end of the period:
  - end of day;
  - the locale's last weekday, end of day;
  - `end` of the month, end of day.
- **Middleware order matters:** `every` runs before `due` in `middlewares` (`src/core/consts.ts`), so `due.parse` can check its value against `task.every`. A `#due/` that is invalid or doesn't fit stays in `body`, and `due` stays unset.

## 2. Cycles
- `occurrenceNear(s, ref)` returns the deadline in the same day, week (`.day()`, Sunday-based) or month as `ref`.
- `shiftedOccurrence(s, ref, k)` moves `k` single periods. For months it steps from the 1st, so the 31st stays the 31st.
- **Intervals:** `locate(s, now, since)` builds the deadline sequence. The origin is the first deadline after `since`, the tracking-row date (or `now` before tracking starts), and `deadlineAt(m) = shiftedOccurrence(s, origin, m × interval)`. It then finds `m` with `deadlineAt(m) <= now < deadlineAt(m + 1)`: an estimate from `diff()`, then adjusted ±1. With an interval of 1, the origin makes no difference.
- `getDeadlineWindow(task, now, since)` returns `beforePrevious`, `previous` and `next`. A deadline at exactly `now` counts as passed.
- Moment keeps the wall-clock time across daylight-saving changes.

## 3. Ledger in the history file
Rows are `<change> | [<type> <detail>] <task body> | YYYY-MM-DD HH:mm`. They are built by `formatDeadlineRowTitle` and parsed by `parseDeadlineRowTitle`.

**Every row is dated when it is written**, like any other history row, so the file stays newest-first. Other code relies on that order; for example, `getTodayRowsASAP` stops at the first row that isn't from today. The deadline a met or missed row closes goes in its detail.

| type | detail | written when |
|---|---|---|
| `deadline_tracked` | the schedule, `formatSchedule`: `week`, `2week fri/1400` | a task is first seen, or its schedule no longer matches its latest tracking row |
| `deadline_met` | `due <deadline>` | a deadline's cycle contains the completion |
| `missed_deadline` | `[xN ]due <deadline>` (the latest deadline when N > 1) | deadlines passed without a completion in their cycle |

Example: `-12 | [missed_deadline x3 due 2026-12-01 23:59] Water plants | 2026-12-02 12:00`.

- **How rows are read:** the date of a tracking row is when tracking started. The date that counts for a met or missed row is the deadline in its detail; rows without one fall back to their own date.

- `parseHistory` sets `HistoryRow.type`, `detail` and `taskBody`, and keeps `title` exactly as written, so the depository is unaffected.
- A row's `change` is 0, except for missed rows of tasks tagged `#penalty` (section 6).

## 4. Assessment (`assessDeadline`)
Only `todo`, `doing` and `done` tasks with a valid schedule are assessed.

1. **Tracking.** Take the latest `deadline_tracked` row for this task. If there is none, or its detail isn't `formatSchedule` of the current schedule, return a tracking row for `now`. No past deadline is judged, but a `done` task completed at or before `previous` is still reset (`stale`).
2. **Completion time.** Taken from `parseCompletedAt` (`completedAtFormat`, or the built-in stamps). If that fails, from the latest history row titled exactly like the task.
3. **Open deadlines.** `closedUntil` is the latest of the tracking row and any met or missed row dated at or after it. The open deadlines are `deadlineAt(k)` for `k = m, m-1, …` while `deadline.startOf("minute") > closedUntil`, bounded by `MAX_CATCH_UP`.
4. **Outcomes** (`splitOutcomes`):
   - **A `done` task with a completion time:** the open deadline whose cycle contains it is met.
   - **A counter with a goal that isn't done:** nothing is met; progress counts toward the oldest open deadline. That progress is `current` minus the steps made after `previous` (below).
   - **Steps after `previous`** (`stepsSince`): the sum of `change` over history rows titled exactly like the task and dated after `previous`, divided by the task's price and rounded. They belong to the current cycle. Tasks without a difficulty write no such rows, so this is 0 for them.
   - **A counter without a goal:** if its progress (as above) is 1 or more, the oldest open deadline is met.
   - **Missed deadlines:** the rest go into one row, with `count` and `steps`.
   - **A `done` task with no completion time at all:** no rows and no reset.
5. **Status.**

| status | condition | effective status | reset |
|---|---|---|---|
| done | completed after `previous` | `done` | no |
| done | completed at or before `previous` | `stale` | yes |
| todo / doing, no counter | open deadlines exist | `missed` (unchanged if the only open deadline was met) | no: the status is the user's |
| todo / doing, counter | open deadlines exist | as above | if the counter or status differs from the new cycle's: `current` = steps after `previous`, status `doing` if that's not 0, else `todo` |
| todo / doing | otherwise | unchanged | no |

**Where it's used:**
- `getEffectiveStatus` is `assessDeadline(...).status`.
- `byToday` shows repeating tasks whose effective status is `todo`, `doing`, `missed` or `stale`.
- `byRecurrance` is `getSchedule(task) !== null`.

## 5. Audit (`auditTasks`)
Called from `useWatchUITaskList` when the recurring filter is on, **only once history has loaded** (`isHistoryParsed === "parsed"`). Before that, every task would look new. `isHistoryParsed` is in the effect's dependencies, so the audit runs as soon as loading finishes.

- **Which tasks:** every repeating task, before `byToday`, **except tasks in ignored folders** (`byIgnore`, e.g. templates). Ignored tasks are never tracked, reset or penalised.
- **For each task**, it:
  1. writes the rows;
  2. resets the task when `reset` is true (`status` and counter from `statusAfterReset` / `counterAfterReset`, defaulting to `todo` and 0; `completedAt` cleared), with `{ ignore: { bind: true } }` like the released `resetRecurringTask`, so YAML bindings in daily notes are left alone.
- **One audit at a time:** calls are queued (`auditQueue`), so an audit starts only after the previous one has written its rows and remembered them. Without this, two effect runs close together (e.g. history finishing loading while a filter changes) could both log the same deadline. The hook also drops the results of a run that a newer run replaced (`isStale`).
- **Failed writes:** `addHistoryRow` resolves `false` when the history file isn't loaded. The audit then stops at once: no reset, no penalty, and nothing remembered.
- **Rows in memory:** rows written during the session are kept in memory until the loaded history contains them. This stops a stale `historyRows` from logging a row twice. Once a row appears in history it's dropped from memory, so a row the user later deletes from the file is logged again rather than kept alive. `resetAuditMemory` clears the memory for tests.
- **Result:** it returns the penalties, which the hook shows as notices.

## 6. Missed-deadline penalties
- **Opt-in per task:** the `#penalty` tag (`src/core/middleware/penalty.ts`) sets `task.penalty`. It matches the whole tag only, so `#penalty-free` and `#penalty/x` are left alone. It is registered after `due` in `middlewares`, and has no effect without `#every/`. There is no global setting.
- **Editor:** `RepeatEditor` shows the checkbox only when the task repeats, and removes the tag when the repeat is removed.
- **Amount:** for a task with `#penalty`, a missed row's `change` is `-(priceOf(task) × steps)`, rounded to 2 decimals (0.1 × 3 is -0.3, not -0.30000000000000004). `priceOf` is the task's difficulty price, the same lookup `updateStatus` and `updateCounter` use; it's 0 without a difficulty. The amount is fixed in the row when written.
- **Steps** per missed deadline:

| task | steps |
|---|---|
| no counter | 1 |
| counter without a goal | 1 |
| counter with a goal, `done` | `goal` for each missed deadline |
| counter with a goal, not `done` | oldest open deadline: `goal - current` clamped to `[0, goal]`; each later one: `goal` |

- **Completion rewards** are unchanged: a late completion earns as usual, because it belongs to the next cycle.
- **Balance:** it can go negative. Credit mode only affects buying rewards (`BuyReward.tsx`); moving points into the depository is refused while the amount is over the balance.

## 7. Counters and the cycle reset
This replaces the released `resetRecurringTask`:

| | released `resetRecurringTask` | `auditTasks` |
|---|---|---|
| When | an `#every/` task shows again in the Today view, and is `done` | a new cycle starts: open deadlines were recorded, or a `done` task's completion is from an earlier cycle |
| Status | `done` → `todo` | `done` → `todo`; for counters, `doing` → `todo` unless steps were made this cycle. A non-counter `doing` task is left alone. |
| Counter | set to 0 only if it has no goal or reached its goal | set to the steps made since the latest deadline (0 for tasks without a difficulty) |
| Bindings | left alone (`{ ignore: { bind: true } }`) | same |

How counter progress relates to deadlines:
- The count has no timestamps. When several deadlines are open, progress is credited to the **oldest**, and the later ones are treated as having 0 steps.
- A counter with a goal becomes `done` at its goal (`updateCounter`), so it has a completion stamp.
- A counter without a goal never becomes `done`, so its outcome comes from its progress being 1 or more.
- **Late audits:** the audit only runs when the view loads with the recurring filter. Steps made after a deadline but before the audit are told apart by their history rows (`stepsSince`), so they stay in the new cycle. Counters without a difficulty have no such rows: their steps all go to the missed deadlines.

## 8. Completion stamp
`completedAt.stringify` keeps an existing `completedAt` and only writes a new stamp when there is none. `updateStatus` and `updateCounter` clear `completedAt` when a task becomes `done`, so a new completion gets a fresh stamp, while saving a done task from the editor keeps its original time (and so its cycle).


## Testing
`tests/due.test.ts` passes a fixed `now`, and `since` where it matters, to every function. It covers:
- the syntax rules, including combinations that don't fit;
- each period and intervals;
- short months, leap years, the turn of the year and daylight-saving changes;
- catching up, schedule changes, and the history fallback;
- counters and penalties.

It passes in any time zone, e.g. `TZ=Europe/Paris pnpm test`.
