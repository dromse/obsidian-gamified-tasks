import { HistoryRow } from "@hooks/useHistory";
import { Status, Task } from "@core/types";
import { GamifiedTasksSettings } from "@types";
import { Workspace } from "obsidian";
import { generatePastDaysArray, getAmountOfPastDays } from "./date";
import { executeCondition } from "./task";
import { getEffectiveStatus } from "./effective-status";

/**
 * Use currying to set search filter and return callback to call in filter
 */
export const bySearch =
	(searchFilter: string) =>
		(task: Task): boolean =>
			task.body
				? task.body.toLowerCase().includes(searchFilter.toLowerCase())
				: true;

/**
 * Use currying to set tag filters and return callback to call in filter
 */
export const byTag =
	(tagFilter: string, hasOnlyThisTags: boolean) =>
		(task: Task): boolean => {
			if (tagFilter.length === 0) {
				return true;
			}

			const tags = tagFilter
				.split(",")
				.map((tag) => tag.trim())
				.filter((trimmedTag) => trimmedTag !== "")
				.map((tag) => "#" + tag.toLowerCase());

			const doesTaskInclude = (tag: string): boolean =>
				task.lineContent.toLowerCase().includes(tag);

			if (hasOnlyThisTags) {
				return tags.every((tag) => doesTaskInclude(tag));
			} else {
				return tags.some((tag) => doesTaskInclude(tag));
			}
		};

/**
 * Use currying to set note filters and return callback to call in filter
 */
export const byNote =
	(noteFilter: string, isFromCurrentNote: boolean, workspace: Workspace) =>
		(task: Task): boolean => {
			if (isFromCurrentNote) {
				const activeNote = workspace.getActiveFile();

				if (activeNote) {
					return task.path === activeNote.path;
				}

				return false;
			}

			if (noteFilter === "") {
				return true;
			}

			return task.path === noteFilter + ".md";
		};

/**
 * Use currying to set status filter and return callback to call in filter
 */
export const byStatus =
	(statusFilter: Array<Status>) =>
		(task: Task): boolean => {
			if (!task.status) {
				return false;
			}

			if (statusFilter.length === 0) {
				return true;
			}

			return statusFilter.includes(task.status);
		};

/**
 * Use currying to set history rows and return callback to call in filter, pass conditions
 */
export const byToday =
	(historyRows: ReadonlyArray<HistoryRow>) =>
		(task: Task): boolean => {
			if (task.condition) {
				return true;
			}

			if (task.due) {
				const effectiveStatus = getEffectiveStatus(task, historyRows);
				return (
					effectiveStatus === "doing" ||
					effectiveStatus === "missed" ||
					effectiveStatus === "stale" ||
					effectiveStatus === "todo"
				);
			}

			if (!task.every) {
				return false;
			}

			let amountOfDaysToShowAgain = getAmountOfPastDays(task.every);

			if (!amountOfDaysToShowAgain) {
				return false;
			}

			const pastDaysList = generatePastDaysArray(amountOfDaysToShowAgain);

			const dateRange = historyRows
				.filter((row) => pastDaysList.includes(row.date.split(" ")[0]))
				.map((row) => row.title);

			const isTaskNotAppearInPastDays = !dateRange.some(
				(title) => title === task.body,
			);

			if (task.counter && task.status === "doing") {
				const isCounterNotFull = task.counter.current !== task.counter.goal;

				if (isCounterNotFull) {
					return true;
				}
			}

			return isTaskNotAppearInPastDays;
		};

export const byRecurrance = (task: Task): boolean =>
	task.every || task.due ? true : false;

/**
 * Filter tasks with condition by success condition.
 */
export const filterBySuccessCondition = async (
	tasks: Array<Task>,
): Promise<Array<Task>> => {
	const tasksToShow = await tasks.reduce<Promise<Array<Task>>>(
		async (promiseAcc, task) => {
			const acc = await promiseAcc;

			if (task.condition) {
				const shouldShow = await executeCondition(task);

				if (shouldShow) {
					acc.push(task);
				}

				return acc;
			}

			return Promise.resolve(acc);
		},
		Promise.resolve([]),
	);

	return tasksToShow;
};

export const byIgnore =
	(settings: GamifiedTasksSettings) =>
		(task: Task): boolean => {
			const { ignoreList = [] } = settings || {};

			const isIgnoreFile = !ignoreList.some((ignorePattern) =>
				task.path.startsWith(ignorePattern),
			);

			return isIgnoreFile;
		};
