# User Guide: Repeating Tasks and Deadlines

Two tags make a task repeat:
- `#every/` says **how often**: every day, week or month, or every N of them.
- `#due/` says **when the deadline falls** within each repeat. It's optional; without it, the deadline is the end of the day, week or month.

Your history file records whether you made each deadline.

## Syntax

| Repeats | Tags |
|---|---|
| Every day, by the end of the day | `#every/day` |
| Every day at 18:00 | `#every/day #due/1800` |
| Every 3 days at 09:00 | `#every/3day #due/0900` |
| Every week, by the end of the week | `#every/week` |
| Every Friday at 14:00 | `#every/week #due/fri/1400` |
| Every other Friday | `#every/2week #due/fri` |
| Every month, by the end of the month | `#every/month` |
| The 15th of every month at 09:00 | `#every/month #due/15/0900` |
| The last day of every quarter at 17:00 | `#every/3month #due/end/1700` |

### What `#due/` can say
It depends on the period:

| `#every/` | `#due/` | Examples |
|---|---|---|
| days | a time | `#due/1800` |
| weeks | a weekday, optionally with a time | `#due/fri`, `#due/fri/1800` |
| months | a day of the month or `end`, optionally with a time | `#due/15`, `#due/15/1800`, `#due/end/1800` |

- **Times** are 4 digits, `HHmm` (24-hour). Without a time, the deadline is 23:59.
- **Weekdays** are `sun`, `mon`, `tue`, `wed`, `thu`, `fri`, `sat`.
- **Days of the month** go from `1` to `31`. In shorter months, a day the month doesn't have moves to the last day: `31` is 30 April, and 28 or 29 February.
- **The end of the week** follows your language setting in Obsidian: Saturday if weeks start on Sunday, Sunday if they start on Monday.
- **A `#due/` that doesn't fit** stays in the task text and has no effect. That includes one without `#every/`, one with the wrong kind of value (`#every/week #due/15`), and invalid values (`#due/fri/2500`).

### "Every other" and other intervals
With a number (`2week`, `3month`), the plugin counts from the first deadline after it started tracking the task. For example, `#every/2week #due/fri` added on a Monday is first due that Friday, then every second Friday after it.

### The task editor
Choose **Repeat every** [N] [Day(s) / Week(s) / Month(s)], then the **Deadline**:
- for days, a time;
- for weeks, a weekday or "End of week";
- for months, a day, "End of month" or "Last day (end)".

A time can be added once a day is chosen. The time box also accepts `14:00` or `9:00`.

## How it works
Each deadline starts a new cycle. For `#every/week #due/fri`, a cycle runs from just after one Friday's deadline to the next Friday's deadline.

- **Today view** (recurring filter): the task appears until you complete it for the current cycle. It hides once done and reappears when the next cycle starts.
- **Completing on time**: when the deadline passes, a `[deadline_met due …]` row goes into your history, and the task is unchecked for the new cycle. Daily-note properties bound to the task (`#bind`) are not changed when it is unchecked.
- **Missing a deadline**: if a deadline passes and the task wasn't completed in that cycle, a `[missed_deadline]` row goes into your history. This also applies if you complete it late; the late completion counts toward the next deadline and earns its points as usual. A task you were working on (`[/]`) stays as it is, unless it's a counter (see below).
- **Several missed deadlines**: if several passed while the view was closed, one row records them all, such as `[missed_deadline x4 due 2026-12-01 23:59] Water plants`. Like all history rows, it is dated when written; `due …` is the latest deadline it covers.
- **Starting to track**: the first time the plugin sees a repeating task, it adds a `[deadline_tracked week fri/1400] Task` row recording the schedule. A deadline that passed before that row is never counted as missed.
- **Changing the schedule**: if you change a task's `#every/` or `#due/`, tracking starts again from that moment, and deadlines before the change are not judged.

These rows have a value of `0`, unless the task is tagged `#penalty` (see below). Denied (`[-]`) and delayed (`[?]`) tasks are left alone.

## Counter tasks
A counter task (`#count/…`) starts each cycle at 0.

- **With a goal** (`#count/0/10`): reaching the goal completes the task. A deadline is met if the goal was reached during that cycle.
- **Without a goal** (`#count/0`): one step or more meets the deadline. At 0, it is missed.

If several deadlines passed while the view was closed, the count you reached is credited to the oldest of them. The later ones count as having 0 steps.

Steps you made after the latest deadline belong to the current cycle: they are not credited to the missed deadlines, and the counter keeps them when it is reset. The plugin can only tell when a step was made from its history row, so this works for counters with a difficulty. Without one, all steps are credited to the missed deadlines and the counter goes back to 0.

## Losing points for missed deadlines
Add `#penalty` to a repeating task to make its missed deadlines cost points, for example `#every/week #due/fri/1400 #diff/hard #penalty`. In the task editor, tick **Lose points for missed deadlines**. Tasks without `#penalty` never lose points.

A task's points are the price of its difficulty (`#diff/…`); a task without a difficulty costs nothing even with `#penalty`. `#penalty` on a task without `#every/` has no effect, and removing the repeat in the editor also removes it.

- **Ordinary tasks**: each missed deadline costs the task's price. Three missed deadlines on a 4-point task cost 12, in one row: `-12 | [missed_deadline x3 due 2026-12-01 23:59] Task | 2026-12-02 12:00`.
- **Counters with a goal**: each missing step costs the price. With a goal of 10 at 4 points, stopping at 6 costs (10 − 6) × 4 = 16, and a deadline with no progress costs 40.
- **Counters without a goal**: each missed deadline costs the price once.

A notice tells you how much you lost. Points are never deducted for deadlines before a task started being tracked, or before you changed its schedule. Adding `#penalty` later doesn't charge for deadlines already recorded. Long absences are charged in full.

**Without credit mode**, penalties still apply and your balance can go below zero. While it's negative you can't buy rewards or move points into the depository, but you can take points out of the depository to cover the debt. With credit mode on, you can also buy rewards while in debt.

## Things to know
- Repeating tasks are checked when the Gamified Tasks view loads with the recurring filter on, once your history file has loaded. Tasks in folders on your ignore list (such as templates) are never checked or penalised.
- The plugin finds out when you completed a task from its completion stamp (`✅ …`). If there's no stamp, it uses the latest history row for that task, which exists only for tasks with a difficulty. With neither, it can't tell which cycle the completion belongs to, so the task stays done.
- Editing a completed task in the task editor keeps its completion stamp. The stamp is only renewed when the task is completed again.
- History rows are matched to tasks by their text. If you rename a task, it is tracked as a new task.
