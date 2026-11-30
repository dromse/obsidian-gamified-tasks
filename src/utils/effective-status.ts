import { Status, Task } from "@core/types";
import { HistoryRow } from "@hooks/useHistory";
import { moment } from "obsidian";

export type EffectiveStatus = "todo" | "doing" | "done" | "missed" | "stale";

/**
 * Calculates the effective status of a task based on its deadline and history.
 * This is used to handle recurring tasks with fixed-day deadlines.
 */
export const getEffectiveStatus = (task: Task, history: HistoryRow[]): EffectiveStatus => {
	if (!task.due) {
		return task.status || "todo";
	}

	const dayOfWeekMap: Record<string, number> = {
		sun: 0,
		mon: 1,
		tue: 2,
		wed: 3,
		thu: 4,
		fri: 5,
		sat: 6,
	};

	const [dayPart, timePart] = task.due.split(" ");
	const targetDay = dayOfWeekMap[dayPart.toLowerCase()];

	if (targetDay === undefined) {
		return task.status || "todo";
	}

	const now = moment();
	
	// Calculate the deadline for the current cycle.
	// We use the targetDay of the current week.
	let deadline = moment().day(targetDay);

	if (timePart) {
		// If time is provided (e.g., "14:00"), apply it to the deadline.
		const [hours, minutes] = timePart.split(":").map(Number);
		deadline.set({ hour: hours, minute: minutes, second: 0, millisecond: 0 });
	} else {
		// If no time is provided, the deadline is the end of that day.
		deadline.endOf("day");
	}

	// If the deadline for this cycle has already passed
	if (deadline.isBefore(now)) {
		if (task.status === "done") {
			const completedAt = task.completedAt ? moment(task.completedAt) : null;
			if (completedAt && completedAt.isSameOrBefore(deadline)) {
				return "done";
			} else {
				// Task was completed after the deadline, or not completed at all but marked done.
				return "stale";
			}
		} else {
			// Task is not done and the deadline has passed.
			return "missed";
		}
	} else {
		// The deadline is now or later this week.
		if (task.status === "done") {
			return "done";
		} else {
			return task.status || "todo";
		}
	}
};
