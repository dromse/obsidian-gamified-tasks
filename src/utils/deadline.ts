import type { Status, Task } from "@core/types";
import type { HistoryRow } from "@hooks/useHistory";
import type { GamifiedTasksSettings } from "@types";
import { moment } from "obsidian";

/**
 * Status of a repeating task (`#every/`, optionally with `#due/`), as seen by the current cycle.
 *
 * - `missed`: one or more deadlines passed while the task was not done.
 * - `stale`: the task is marked done, but that completion belongs to an earlier cycle.
 */
export type EffectiveStatus = Status | "missed" | "stale";

/** History row types used to keep a ledger of deadline outcomes. */
export const DeadlineRowType = {
	/** Written when tracking starts: for a new task, or when its schedule changes. Detail: the schedule. */
	tracked: "deadline_tracked",
	/** Written when a deadline was met (task completed in that deadline's cycle). */
	met: "deadline_met",
	/** Written when deadlines passed without the task being completed. Detail: `xN` for N > 1. */
	missed: "missed_deadline",
} as const;

export type DeadlineRowTypeValue = (typeof DeadlineRowType)[keyof typeof DeadlineRowType];

const DEADLINE_ROW_TYPES: ReadonlyArray<string> = Object.values(DeadlineRowType);

/** Date format of history rows. */
export const HISTORY_DATE_FORMAT = "YYYY-MM-DD HH:mm";

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

/** Monthly deadline on the last day of the month. */
export const MONTH_END = "end";

export type PeriodUnit = "day" | "week" | "month";

export type Every = { unit: PeriodUnit; interval: number };

type Time = { hour: number; minute: number };

/** Deadline within one period: weekday (weekly), day of month or `MONTH_END` (monthly), and time. */
export type DueWithin = { anchor: number | typeof MONTH_END | null; time: Time | null };

/**
 * A repeating schedule: `#every/` gives the period, `#due/` the deadline within it.
 * Without `#due/`, the deadline is the end of the period.
 */
export type Schedule = Every &
	DueWithin & {
		/** Whether the deadline comes from a `#due/` tag. */
		hasDueTag: boolean;
	};

const pad = (n: number): string => String(n).padStart(2, "0");

/** Parse an `#every/` value: `day`, `week`, `month`, optionally prefixed with a number (`2week`). */
export const parseEvery = (every: string | undefined): Every | null => {
	const match = every?.trim().toLowerCase().match(/^(\d+)?(day|week|month)$/);

	if (!match) {
		return null;
	}

	const interval = match[1] ? Number(match[1]) : 1;

	return interval >= 1 ? { unit: match[2] as PeriodUnit, interval } : null;
};

/** Canonical `#every/` value: `week`, `2week`. */
export const formatEvery = ({ unit, interval }: Every): string =>
	interval === 1 ? unit : `${interval}${unit}`;

const parseTime = (hhmm: string | undefined): Time | null | undefined => {
	if (hhmm === undefined) {
		return null;
	}

	const hour = Number(hhmm.slice(0, 2));
	const minute = Number(hhmm.slice(2));

	return hour <= 23 && minute <= 59 ? { hour, minute } : undefined;
};

/**
 * Parse a `#due/` value for a period. Returns `null` if it is invalid or doesn't fit:
 * - day periods: a time only, `1800`;
 * - week periods: a weekday, `fri` or `fri/1800`;
 * - month periods: a day of month or `end`, `15`, `15/1800`, `end`, `end/1800`.
 */
export const parseDue = (unit: PeriodUnit, due: string | undefined): DueWithin | null => {
	const value = due?.trim().toLowerCase() ?? "";
	const pattern = {
		day: /^()(\d{4})$/,
		week: /^(sun|mon|tue|wed|thu|fri|sat)(?:\/(\d{4}))?$/,
		month: /^(end|\d{1,2})(?:\/(\d{4}))?$/,
	}[unit];
	const match = value.match(pattern);

	if (!match) {
		return null;
	}

	const time = parseTime(match[2]);

	if (time === undefined) {
		return null;
	}

	if (unit === "day") {
		return { anchor: null, time };
	}

	if (unit === "week") {
		return { anchor: WEEKDAYS.indexOf(match[1] as (typeof WEEKDAYS)[number]), time };
	}

	if (match[1] === MONTH_END) {
		return { anchor: MONTH_END, time };
	}

	const date = Number(match[1]);

	return date >= 1 && date <= 31 ? { anchor: date, time } : null;
};

/** Canonical `#due/` value: `1800`, `fri/1400`, `15`, `end/1700`. */
export const formatDue = (unit: PeriodUnit, { anchor, time }: DueWithin): string => {
	const hhmm = time ? `${pad(time.hour)}${pad(time.minute)}` : "";
	const day = unit === "week" ? WEEKDAYS[anchor as number] : unit === "month" ? String(anchor) : "";

	return [day, hhmm].filter(Boolean).join("/");
};

/** Validate a `#due/` value against an `#every/` value; returns its canonical form or `null`. */
export const normalizeDue = (due: string, every: string | undefined): string | null => {
	const period = parseEvery(every);
	const within = period ? parseDue(period.unit, due) : null;

	return period && within ? formatDue(period.unit, within) : null;
};

/** The deadline when there is no `#due/`: the end of the day, week (per locale) or month. */
const endOfPeriod = (unit: PeriodUnit): DueWithin => {
	if (unit === "week") {
		return { anchor: (moment.localeData().firstDayOfWeek() + 6) % 7, time: null };
	}

	return { anchor: unit === "month" ? MONTH_END : null, time: null };
};

/** The schedule of a task from its `every` and `due`, or `null` if it doesn't repeat. */
export const parseSchedule = (every: string | undefined, due: string | undefined): Schedule | null => {
	const period = parseEvery(every);

	if (!period) {
		return null;
	}

	if (!due) {
		return { ...period, ...endOfPeriod(period.unit), hasDueTag: false };
	}

	const within = parseDue(period.unit, due);

	return within ? { ...period, ...within, hasDueTag: true } : null;
};

export const getSchedule = (task: Task): Schedule | null => parseSchedule(task.every, task.due);

/** Canonical text of a schedule, as recorded in tracking rows: `week`, `2week fri/1400`. */
export const formatSchedule = (schedule: Schedule): string =>
	schedule.hasDueTag
		? `${formatEvery(schedule)} ${formatDue(schedule.unit, schedule)}`
		: formatEvery(schedule);

/** The deadline that falls in the same day, week or month as `ref`. */
const occurrenceNear = (s: Schedule, ref: moment.Moment): moment.Moment => {
	const deadline = ref.clone();

	if (s.unit === "week") {
		deadline.day(s.anchor as number);
	}

	if (s.unit === "month") {
		const days = deadline.daysInMonth();
		deadline.date(s.anchor === MONTH_END ? days : Math.min(s.anchor as number, days));
	}

	if (s.time) {
		deadline.set({ hour: s.time.hour, minute: s.time.minute, second: 0, millisecond: 0 });
	} else {
		deadline.endOf("day");
	}

	return deadline;
};

/** The deadline `k` single periods away from the one near `ref`. */
const shiftedOccurrence = (s: Schedule, ref: moment.Moment, k: number): moment.Moment => {
	// Months differ in length: step from the 1st, then pick the day, so the 31st stays the 31st.
	const base = s.unit === "month" ? ref.clone().startOf("month") : ref.clone();

	return occurrenceNear(s, base.add(k, s.unit));
};

/**
 * Deadlines repeat every `interval` periods, counted from `origin`: the first
 * deadline after `since` (when tracking started). `deadlineAt(m)` is the m-th one.
 */
const locate = (
	s: Schedule,
	now: moment.Moment,
	since: moment.Moment,
): { deadlineAt: (m: number) => moment.Moment; m: number } => {
	const near = occurrenceNear(s, since);
	const origin = near.isAfter(since) ? near : shiftedOccurrence(s, since, 1);
	const deadlineAt = (m: number): moment.Moment => shiftedOccurrence(s, origin, m * s.interval);

	let m = Math.floor(now.diff(origin, s.unit, true) / s.interval);

	while (deadlineAt(m).isAfter(now)) {
		m--;
	}

	while (!deadlineAt(m + 1).isAfter(now)) {
		m++;
	}

	return { deadlineAt, m };
};

export type DeadlineWindow = {
	/** Deadline before `previous`; `(beforePrevious, previous]` is the last closed cycle. */
	beforePrevious: moment.Moment;
	/** Most recent deadline at or before `now`. */
	previous: moment.Moment;
	/** First deadline after `now`; `(previous, next]` is the current cycle. */
	next: moment.Moment;
};

/**
 * Previous, current and next deadlines of a task, or `null` if it doesn't repeat.
 * `since` (default `now`) is when tracking started; it only matters for intervals above 1.
 */
export const getDeadlineWindow = (
	task: Task,
	now: moment.Moment = moment(),
	since: moment.Moment = now,
): DeadlineWindow | null => {
	const schedule = getSchedule(task);

	if (!schedule) {
		return null;
	}

	const { deadlineAt, m } = locate(schedule, now, since);

	return { beforePrevious: deadlineAt(m - 1), previous: deadlineAt(m), next: deadlineAt(m + 1) };
};

/**
 * Read the completion time from a task's `completedAt` stamp.
 *
 * Supports a custom `completedAtFormat` and the built-in stamps
 * (`✅ [[2024-01-01|2024-01-01 | 14:00]]`, `✅ [2024-01-01 | 14:00](...)`).
 * Returns `null` if no date can be found.
 */
export const parseCompletedAt = (
	completedAt: string | undefined,
	settings?: Partial<Pick<GamifiedTasksSettings, "completedAtFormat">>,
): moment.Moment | null => {
	if (!completedAt) {
		return null;
	}

	if (settings?.completedAtFormat) {
		const custom = moment(completedAt, settings.completedAtFormat, true);

		if (custom.isValid()) {
			return custom;
		}
	}

	const dateTime = completedAt.match(/(\d{4}-\d{2}-\d{2})(?:\s*\|\s*|\s+|T)(\d{2}:\d{2})/);

	if (dateTime) {
		const parsed = moment(`${dateTime[1]} ${dateTime[2]}`, HISTORY_DATE_FORMAT, true);

		if (parsed.isValid()) {
			return parsed;
		}
	}

	const date = completedAt.match(/\d{4}-\d{2}-\d{2}/);

	if (date) {
		const parsed = moment(date[0], "YYYY-MM-DD", true);

		if (parsed.isValid()) {
			return parsed.startOf("day");
		}
	}

	return null;
};

export type DeadlineRowTitle = {
	type: DeadlineRowTypeValue;
	/**
	 * `deadline_tracked`: the schedule (`2week fri/1400`).
	 * `deadline_met` / `missed_deadline`: `[xN ]due YYYY-MM-DD HH:mm`, the deadline (the latest one for
	 * a row covering N missed deadlines).
	 */
	detail?: string;
	taskBody: string;
};

/** Detail of a met or missed row: optional `xN` count and the deadline. */
export const formatOutcomeDetail = (deadline: moment.Moment, count = 1): string =>
	`${count > 1 ? `x${count} ` : ""}due ${deadline.format(HISTORY_DATE_FORMAT)}`;

/** Deadline recorded in a met or missed row's detail, or `null`. */
const deadlineInDetail = (detail: string | undefined): moment.Moment | null => {
	const match = detail?.match(/due (\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/);
	const date = match ? moment(match[1], HISTORY_DATE_FORMAT, true) : null;

	return date?.isValid() ? date : null;
};

/** Title of a ledger row: `[type] Task` or `[type detail] Task`. */
export const formatDeadlineRowTitle = ({ type, detail, taskBody }: DeadlineRowTitle): string =>
	`[${detail ? `${type} ${detail}` : type}] ${taskBody}`;

/** Split a ledger row title into its parts. Returns `null` for any other row. */
export const parseDeadlineRowTitle = (title: string): DeadlineRowTitle | null => {
	const match = title.match(/^\[(\w+)(?: ([^\]]+))?\] (.*)$/);

	if (!match || !DEADLINE_ROW_TYPES.includes(match[1])) {
		return null;
	}

	const [, type, detail, taskBody] = match;

	return detail
		? { type: type as DeadlineRowTypeValue, detail, taskBody }
		: { type: type as DeadlineRowTypeValue, taskBody };
};

/**
 * A ledger row for one task. `date` is when tracking started (`deadline_tracked`) or
 * the deadline the row closes (met/missed, from its detail; rows without one use their date).
 */
type LedgerRow = { type: DeadlineRowTypeValue; detail?: string; date: moment.Moment };

const ledgerRowsFor = (history: ReadonlyArray<HistoryRow>, taskBody: string): Array<LedgerRow> =>
	history.reduce<Array<LedgerRow>>((acc, row) => {
		const parsed = parseDeadlineRowTitle(row.title);
		const date = moment(row.date, [HISTORY_DATE_FORMAT, "YYYY-MM-DD"], true);

		if (parsed && date.isValid() && parsed.taskBody === taskBody) {
			const deadline = parsed.type === DeadlineRowType.tracked ? null : deadlineInDetail(parsed.detail);
			acc.push({ type: parsed.type, detail: parsed.detail, date: deadline ?? date });
		}

		return acc;
	}, []);

const latest = (dates: ReadonlyArray<moment.Moment>): moment.Moment | null =>
	dates.reduce<moment.Moment | null>((max, d) => (!max || d.isAfter(max) ? d : max), null);

/** Safety bound on how many past deadlines are walked back (~27 years of daily deadlines). */
const MAX_CATCH_UP = 10_000;

export type LedgerEntry = {
	type: DeadlineRowTypeValue;
	date: moment.Moment;
	detail?: string;
	/** Missed rows: how many deadlines the row covers. */
	count?: number;
	/**
	 * Missed rows: how many times the task's price is lost. One per deadline, or for
	 * counters with a goal, the steps that were missing at each deadline.
	 */
	steps?: number;
};

export type DeadlineAssessment = {
	/** Status to show for the current cycle. */
	status: EffectiveStatus;
	/** Ledger rows to append to history. */
	rows: Array<LedgerEntry>;
	/** Whether to rewrite the task for the current cycle (`completedAt` cleared). */
	reset: boolean;
	/** Status after the reset; `todo` when absent. */
	statusAfterReset?: Status;
	/** Counter value after the reset (steps made in the current cycle); 0 when absent. */
	counterAfterReset?: number;
};

type AssessSettings = Partial<Pick<GamifiedTasksSettings, "completedAtFormat" | "difficulties">>;

/** Price of one completion (or one counter step) of a task: its difficulty's price, or 0. */
export const priceOf = (task: Task, settings?: AssessSettings): number =>
	settings?.difficulties?.find((d) => d.name === task.difficulty)?.price ?? 0;

/**
 * Counter steps made after `since`, from the history rows `updateCounter` writes
 * (`price × steps`, titled like the task). Those rows exist only for tasks with a
 * difficulty; without one (price 0) this returns 0, and all progress is treated as
 * made before `since`.
 */
const stepsSince = (
	history: ReadonlyArray<HistoryRow>,
	{ taskBody, since, price }: { taskBody: string; since: moment.Moment; price: number },
): number => {
	if (price <= 0) {
		return 0;
	}

	const earned = history
		.filter((row) => row.title === taskBody)
		.filter((row) => moment(row.date, HISTORY_DATE_FORMAT, true).isAfter(since))
		.reduce((sum, row) => sum + row.change, 0);

	return Math.round(earned / price);
};

const ACTIVE_STATUSES: ReadonlyArray<Status> = ["todo", "doing", "done"];

type OpenCycle = { deadline: moment.Moment; cycleStart: moment.Moment };

/**
 * Completion time of a done task without a completion stamp, from history: the date of
 * the latest row titled exactly like the task, if that row earned points. If the latest
 * row is a return (negative, written when the task was unchecked), the current completion
 * left no row, so `null`. Rows of other tasks with the same text can't be told apart.
 */
const lastCompletionInHistory = (
	history: ReadonlyArray<HistoryRow>,
	taskBody: string,
): moment.Moment | null => {
	const rows = history
		.filter((row) => row.title === taskBody)
		.map((row) => ({ change: row.change, date: moment(row.date, [HISTORY_DATE_FORMAT, "YYYY-MM-DD"], true) }))
		.filter((row) => row.date.isValid());
	const newest = rows.reduce<(typeof rows)[number] | null>(
		(max, row) => (!max || row.date.isAfter(max.date) ? row : max),
		null,
	);

	return newest && newest.change > 0 ? newest.date : null;
};

/**
 * Split open deadlines (newest first) into the one that was met, if any, and the
 * missed ones with the steps lost at each.
 *
 * - Done tasks: the deadline whose cycle contains the completion time is met.
 * - Counters with a goal that are not done: progress made before the last deadline
 *   (`progressBefore`) counts toward the oldest open deadline, which misses
 *   `goal - progressBefore` steps; the later ones miss the whole goal.
 * - Counters without a goal: one step or more before the last deadline meets the oldest
 *   open deadline; the later ones (and all of them at 0 steps) are missed, one step each.
 * - Other tasks: every open deadline is missed, one step each.
 */
const splitOutcomes = (
	task: Task,
	open: ReadonlyArray<OpenCycle>,
	{ completed, progressBefore }: { completed: moment.Moment | null; progressBefore: number },
): { met?: OpenCycle; missed: Array<{ cycle: OpenCycle; steps: number }> } => {
	const counter = task.counter;
	const goal = counter?.goal ?? 0;
	const current = progressBefore;
	const oldest = open[open.length - 1];
	const stepsPerDeadline = counter && goal ? goal : 1;

	if (completed) {
		const met = open.find((c) => completed.isAfter(c.cycleStart) && !completed.isAfter(c.deadline));
		return { met, missed: open.filter((c) => c !== met).map((cycle) => ({ cycle, steps: stepsPerDeadline })) };
	}

	if (counter && !goal) {
		const met = current >= 1 ? oldest : undefined;
		return { met, missed: open.filter((c) => c !== met).map((cycle) => ({ cycle, steps: 1 })) };
	}

	return {
		missed: open.map((cycle) => ({
			cycle,
			steps:
				counter && goal && cycle === oldest
					? Math.min(goal, Math.max(0, goal - current))
					: stepsPerDeadline,
		})),
	};
};

/**
 * Decide where a task with a deadline stands and which deadlines still need a ledger row.
 *
 * Tracking starts with a `deadline_tracked` row that records the schedule. Every
 * deadline after the latest of that row and the last met/missed row is open. Open
 * deadlines are split into at most one met deadline and the missed ones (see
 * `splitOutcomes`); missed deadlines go into a single row. If the schedule no longer
 * matches the tracking row, tracking restarts and earlier deadlines are not judged.
 */
export const assessDeadline = (
	task: Task,
	history: ReadonlyArray<HistoryRow>,
	opts: { now?: moment.Moment; settings?: AssessSettings } = {},
): DeadlineAssessment => {
	const now = opts.now ?? moment();
	const status: Status = task.status || "todo";
	const schedule = getSchedule(task);

	if (!schedule || !ACTIVE_STATUSES.includes(status)) {
		return { status, rows: [], reset: false };
	}

	const scheduleText = formatSchedule(schedule);
	const ledger = ledgerRowsFor(history, task.body);
	const trackedAt = latest(ledger.filter((r) => r.type === DeadlineRowType.tracked).map((r) => r.date));
	const trackingRow = ledger.find((r) => r.type === DeadlineRowType.tracked && trackedAt && r.date.isSame(trackedAt));
	const isTracked = trackingRow !== undefined && trackingRow.detail === scheduleText;

	const { deadlineAt, m } = locate(schedule, now, isTracked ? trackingRow.date : now);
	const previous = deadlineAt(m);
	const completed =
		status === "done"
			? parseCompletedAt(task.completedAt, opts.settings) ?? lastCompletionInHistory(history, task.body)
			: null;
	const isCompletedBeforePrevious = completed !== null && !completed.isAfter(previous);

	// New task, or its schedule changed: start tracking now and leave earlier deadlines alone.
	if (!isTracked) {
		const rows = [{ type: DeadlineRowType.tracked, date: now, detail: scheduleText }];

		return isCompletedBeforePrevious
			? { status: "stale", rows, reset: true }
			: { status, rows, reset: false };
	}

	// Rows are written at minute precision, so deadlines are compared from the start of their minute.
	const closedUntil =
		latest([
			trackingRow.date,
			...ledger
				.filter((r) => r.type !== DeadlineRowType.tracked && !r.date.isBefore(trackingRow.date))
				.map((r) => r.date),
		]) ?? trackingRow.date;

	// Deadlines that passed since the last recorded one, newest first.
	const open: Array<OpenCycle> = [];

	for (let k = m; m - k < MAX_CATCH_UP && deadlineAt(k).startOf("minute").isAfter(closedUntil); k--) {
		open.push({ deadline: deadlineAt(k), cycleStart: deadlineAt(k - 1) });
	}

	if (status === "done" && !completed) {
		// Without a completion time there is no way to tell which cycle it belongs to.
		return { status: "done", rows: [], reset: false };
	}

	// Counter steps made since the last deadline belong to the current cycle: they don't
	// count toward past deadlines, and they stay on the counter when it is reset.
	const stepsThisCycle =
		task.counter && status !== "done"
			? stepsSince(history, { taskBody: task.body, since: previous, price: priceOf(task, opts.settings) })
			: 0;
	const progressBefore = (task.counter?.current ?? 0) - stepsThisCycle;

	const { met, missed } = splitOutcomes(task, open, { completed, progressBefore });
	const rows: Array<LedgerEntry> = [];

	if (met) {
		rows.push({ type: DeadlineRowType.met, date: met.deadline, detail: formatOutcomeDetail(met.deadline) });
	}

	if (missed.length > 0) {
		rows.push({
			type: DeadlineRowType.missed,
			date: missed[0].cycle.deadline,
			detail: formatOutcomeDetail(missed[0].cycle.deadline, missed.length),
			count: missed.length,
			steps: missed.reduce((sum, m) => sum + m.steps, 0),
		});
	}

	if (status === "done") {
		return isCompletedBeforePrevious
			? { status: "stale", rows, reset: true }
			: { status: "done", rows, reset: false };
	}

	if (open.length === 0) {
		return { status, rows, reset: false };
	}

	const effective = missed.length > 0 ? "missed" : status;

	// Without a counter, the status is left alone: `doing` may have been set this cycle.
	if (!task.counter) {
		return { status: effective, rows, reset: false };
	}

	// A counter keeps only this cycle's steps, and is `doing` if there are any.
	const statusAfterReset: Status = stepsThisCycle !== 0 ? "doing" : "todo";
	const shouldReset = task.counter.current !== stepsThisCycle || status !== statusAfterReset;

	return shouldReset
		? { status: effective, rows, reset: true, statusAfterReset, counterAfterReset: stepsThisCycle }
		: { status: effective, rows, reset: false };
};

/** Effective status of a task in the current deadline cycle. */
export const getEffectiveStatus = (
	task: Task,
	history: ReadonlyArray<HistoryRow>,
	opts: { now?: moment.Moment; settings?: AssessSettings } = {},
): EffectiveStatus => assessDeadline(task, history, opts).status;

export type AuditHistoryRow = {
	title: string;
	change: number;
	date?: string;
};

/** Writes a row to the history file; resolves `false` if it could not be written. */
export type AddAuditHistoryRow = (row: AuditHistoryRow) => Promise<boolean>;

export type AuditSettings = AssessSettings;

/** A penalty applied by `auditTasks`: `change` is negative. */
export type DeadlinePenalty = { task: Task; count: number; change: number };

/**
 * Rows written by earlier audits in this session that the history passed in doesn't
 * show yet. That history comes from React state and can lag behind the file, so these
 * keep audits from logging twice. A row is dropped once the history contains it, so a
 * row the user later deletes from the file is not kept alive here.
 */
const writtenRows: Array<HistoryRow> = [];

const isSameRow = (a: HistoryRow, b: HistoryRow): boolean =>
	a.title === b.title && a.date === b.date && a.change === b.change;

/** Test helper: forget rows written by earlier audits. */
export const resetAuditMemory = (): void => {
	writtenRows.length = 0;
};

/**
 * Audit repeating tasks: write ledger rows for deadlines that passed, start
 * tracking new or rescheduled tasks, and start a new cycle (status `todo`, counter at 0).
 *
 * For tasks tagged `#penalty`, a missed row's change is
 * `-(price × steps)`. Returns the penalties applied, for notices.
 */
export type AuditOptions = {
	updateTask: (task: Task, newTask: Task, options?: { ignore: { bind: boolean } }) => Promise<unknown>;
	addHistoryRow: AddAuditHistoryRow;
	now?: moment.Moment;
	settings?: AuditSettings;
};

/**
 * Audits run one at a time, in the order they were requested. Writing a row reloads
 * history, which re-runs the task list effect and requests another audit while the
 * first is still writing; run concurrently, both could log (and charge) the same
 * deadline. Queued, the later audit sees the earlier one's rows in `writtenRows`.
 */
let auditQueue: Promise<unknown> = Promise.resolve();

export const auditTasks = (
	tasks: ReadonlyArray<Task>,
	history: ReadonlyArray<HistoryRow>,
	opts: AuditOptions,
): Promise<Array<DeadlinePenalty>> => {
	const run = auditQueue.then(() => runAudit(tasks, history, opts));
	auditQueue = run.catch(() => undefined);

	return run;
};

const runAudit = async (
	tasks: ReadonlyArray<Task>,
	history: ReadonlyArray<HistoryRow>,
	opts: AuditOptions,
): Promise<Array<DeadlinePenalty>> => {
	const { updateTask, addHistoryRow, settings } = opts;
	const now = opts.now ?? moment();
	const penalties: Array<DeadlinePenalty> = [];

	for (let i = writtenRows.length - 1; i >= 0; i--) {
		if (history.some((row) => isSameRow(row, writtenRows[i]))) {
			writtenRows.splice(i, 1);
		}
	}

	for (const task of tasks) {
		if (!getSchedule(task)) {
			continue;
		}

		const result = assessDeadline(task, [...history, ...writtenRows], { settings, now });

		for (const entry of result.rows) {
			// Rounded like the balance, so decimal prices (trivial is 0.1) don't write 0.30000000000000004.
			const loss =
				entry.type === DeadlineRowType.missed && task.penalty
					? Number((priceOf(task, settings) * (entry.steps ?? 0)).toFixed(2))
					: 0;
			// Dated now, like every other history row, so the file stays newest-first;
			// the deadline a met/missed row closes is in its detail.
			const row = {
				title: formatDeadlineRowTitle({ type: entry.type, detail: entry.detail, taskBody: task.body }),
				change: loss > 0 ? -loss : 0,
				date: now.format(HISTORY_DATE_FORMAT),
			};

			// History can't be written (e.g. not loaded yet): stop, and change nothing else.
			if (!(await addHistoryRow(row))) {
				return penalties;
			}

			writtenRows.push(row);

			if (loss > 0) {
				penalties.push({ task, count: entry.count ?? 1, change: -loss });
			}
		}

		if (result.reset) {
			// Like the released `resetRecurringTask`: progress starts again each cycle, and
			// YAML bindings in daily notes are left as they are.
			await updateTask(
				task,
				{
					...task,
					status: result.statusAfterReset ?? "todo",
					completedAt: undefined,
					...(task.counter ? { counter: { ...task.counter, current: result.counterAfterReset ?? 0 } } : {}),
				},
				{ ignore: { bind: true } },
			);
		}
	}

	return penalties;
};
