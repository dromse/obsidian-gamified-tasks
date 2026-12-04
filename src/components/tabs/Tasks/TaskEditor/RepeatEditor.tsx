import React from "react";
import { Task } from "@core/types";
import { formatDue, formatEvery, MONTH_END, parseDue, parseEvery, PeriodUnit } from "@utils/deadline";
import styles from "../../../reusable/styles.module.css";

const UNITS: ReadonlyArray<{ label: string; value: PeriodUnit | "" }> = [
	{ label: "Doesn't repeat", value: "" },
	{ label: "Day(s)", value: "day" },
	{ label: "Week(s)", value: "week" },
	{ label: "Month(s)", value: "month" },
];

const WEEKDAYS = [
	{ label: "End of week", value: "" },
	{ label: "Sunday", value: "sun" },
	{ label: "Monday", value: "mon" },
	{ label: "Tuesday", value: "tue" },
	{ label: "Wednesday", value: "wed" },
	{ label: "Thursday", value: "thu" },
	{ label: "Friday", value: "fri" },
	{ label: "Saturday", value: "sat" },
];

const MONTH_DAYS = [
	{ label: "End of month", value: "" },
	...Array.from({ length: 31 }, (_, i) => ({ label: String(i + 1), value: String(i + 1) })),
	{ label: "Last day (end)", value: MONTH_END },
];

type RepeatForm = {
	unit: PeriodUnit | "";
	interval: string;
	/** Weekday or day of month; `""` means the end of the period. */
	day: string;
	time: string;
	/** `#penalty`: missed deadlines cost the task's points. */
	penalty: boolean;
};

type RepeatEditorProps = {
	newTask: Task;
	setNewTask: (task: Task) => void;
};

const toForm = (task: Task): RepeatForm => {
	const period = parseEvery(task.every);

	if (!period) {
		return { unit: "", interval: "1", day: "", time: "", penalty: Boolean(task.penalty) };
	}

	const within = parseDue(period.unit, task.due);
	const [day, time] = within
		? period.unit === "day"
			? ["", formatDue("day", within)]
			: formatDue(period.unit, within).split("/")
		: ["", ""];

	return {
		unit: period.unit,
		interval: String(period.interval),
		day,
		time: time ?? "",
		penalty: Boolean(task.penalty),
	};
};

/**
 * Turn the time input into `HHmm`. Accepts `1400`, `14:00`, `900` and `9:00`.
 * Returns `""` for an empty input and `null` for an invalid one.
 */
const toHHmm = (input: string): string | null => {
	const trimmed = input.trim();

	if (!trimmed) {
		return "";
	}

	const match = trimmed.match(/^(\d{1,2}):?(\d{2})$/);

	if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
		return null;
	}

	return `${match[1].padStart(2, "0")}${match[2]}`;
};

const toInterval = (input: string): number | null => {
	const n = Number(input);

	return Number.isInteger(n) && n >= 1 ? n : null;
};

/** Build `every`, `due` and `penalty`. Invalid inputs fall back to an interval of 1 and no time. */
const toTags = (form: RepeatForm): { every: string; due: string; penalty: boolean } => {
	// `#penalty` only means something on a repeating task, so it goes with the repeat.
	if (!form.unit) {
		return { every: "", due: "", penalty: false };
	}

	const every = formatEvery({ unit: form.unit, interval: toInterval(form.interval) ?? 1 });
	const time = toHHmm(form.time) ?? "";
	// Days take a time only; weeks and months need a day before a time can be set.
	const due = form.unit === "day" ? time : form.day ? [form.day, time].filter(Boolean).join("/") : "";

	return { every, due, penalty: form.penalty };
};

export default function RepeatEditor({ newTask, setNewTask }: RepeatEditorProps): React.JSX.Element {
	const [form, setForm] = React.useState<RepeatForm>(() => toForm(newTask));
	const isTimeValid = toHHmm(form.time) !== null;
	const isIntervalValid = toInterval(form.interval) !== null;
	const hasUnknownEvery = Boolean(newTask.every) && !parseEvery(newTask.every);

	const update = (changes: Partial<RepeatForm>): void => {
		const next = { ...form, ...changes };

		// A weekday doesn't carry over to a month, and vice versa; the time goes with the day,
		// because the time input is hidden until a day is chosen again.
		if (changes.unit !== undefined && changes.unit !== form.unit) {
			next.day = "";
			next.time = "";
		}

		// Back to "end of period": the time input is hidden, so drop its value too.
		if (changes.day === "" && next.unit !== "day") {
			next.time = "";
		}

		setForm(next);
		setNewTask({ ...newTask, ...toTags(next) });
	};

	const days = form.unit === "week" ? WEEKDAYS : MONTH_DAYS;
	const canSetTime = form.unit === "day" || Boolean(form.day);

	return (
		<div className="flex-column">
			<div className="flex-items-center">
				<label htmlFor="repeat-unit">Repeat every:</label>
				{form.unit && (
					<input
						type="number"
						min={1}
						aria-label="Interval"
						aria-invalid={!isIntervalValid}
						className={`${styles.taskSelectOption} ml-2 w-14`}
						value={form.interval}
						onChange={(e) => update({ interval: e.target.value })}
					/>
				)}
				<select
					id="repeat-unit"
					className={`${styles.taskSelectOption} ml-2`}
					value={form.unit}
					onChange={(e) => update({ unit: e.target.value as RepeatForm["unit"] })}
				>
					{UNITS.map((u) => (
						<option key={u.value} value={u.value}>
							{u.label}
						</option>
					))}
				</select>
			</div>

			{form.unit && (
				<div className="flex-items-center">
					<label htmlFor="repeat-day">Deadline:</label>
					{form.unit !== "day" && (
						<select
							id="repeat-day"
							className={`${styles.taskSelectOption} ml-2`}
							value={form.day}
							onChange={(e) => update({ day: e.target.value })}
						>
							{days.map((d) => (
								<option key={d.value} value={d.value}>
									{d.label}
								</option>
							))}
						</select>
					)}
					{canSetTime && (
						<input
							type="text"
							placeholder="HHmm"
							aria-label="Time"
							aria-invalid={!isTimeValid}
							className={`${styles.taskSelectOption} ml-2 w-16`}
							value={form.time}
							onChange={(e) => update({ time: e.target.value })}
						/>
					)}
					{form.unit === "day" && !form.time && <small className="ml-2">end of day</small>}
				</div>
			)}

			{form.unit && (
				<label className="flex-items-center">
					<input
						type="checkbox"
						checked={form.penalty}
						onChange={(e) => update({ penalty: e.target.checked })}
					/>
					<span className="ml-2">Lose points for missed deadlines (#penalty)</span>
				</label>
			)}

			{form.unit === "month" && Number(form.day) > 28 && (
				<small>In shorter months, the deadline is the last day of the month.</small>
			)}

			{canSetTime && !isTimeValid && (
				<small className="text-[color:var(--text-error)]">
					Time must be HHmm, e.g. 1400 (00:00–23:59). Until fixed, the deadline is the end of the day.
				</small>
			)}

			{form.unit && !isIntervalValid && (
				<small className="text-[color:var(--text-error)]">
					The interval must be a whole number of 1 or more. Until fixed, it is 1.
				</small>
			)}

			{hasUnknownEvery && !form.unit && (
				<small className="text-[color:var(--text-error)]">
					This task has an #every/ value that isn't recognised: {newTask.every}. Choose a period to replace it.
				</small>
			)}
		</div>
	);
}
