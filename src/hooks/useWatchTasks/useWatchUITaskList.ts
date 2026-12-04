import { GamifiedTasksConstants } from "@consts";
import { Task } from "@core/types";
import { useApp } from "@hooks/useApp";
import useEditTasks from "@hooks/useEditTasks";
import useHistory from "@hooks/useHistory";
import { useSettings } from "@hooks/useSettings";
import { useFilters } from "@providers/FiltersProvider";
import { useSorting } from "@providers/SortingProvider";
import {
	byIgnore,
	byNote,
	byRecurrance,
	bySearch,
	byStatus,
	byTag,
	byToday,
	filterBySuccessCondition
} from "@utils/filter";
import { sortBy } from "@utils/sort";
import { Notice, TFile } from "obsidian";
import React from "react";
import { auditTasks } from "@utils/deadline";
import { formatCoins } from "@utils/string";

type Result = {
	tasks: Array<Task>;
	watchUITaskList: () => void;
	forceUpdateUITaskList: () => void
};

export default function useWatchUITaskList(): Result {
	const [activeFile, setActiveFile] = React.useState<TFile | null>(null);
	const [tasks, setTasks] = React.useState<Array<Task>>([]);
	const [shouldUpdateUI, setShouldUpdateUI] = React.useState(false)

	const sorting = useSorting();
	const filters = useFilters();
	const settings = useSettings()!;
	const { historyRows, addHistoryRow, isHistoryParsed } = useHistory();

	const { workspace } = useApp()!;
	const { updateTask } = useEditTasks();

	const forceUpdateUITaskList = (): void => setShouldUpdateUI(prev=>!prev)

	async function getTodayTasks(tasks: ReadonlyArray<Task>): Promise<Array<Task>> {
		// Audit only against the loaded history: before that, every task would look new.
		// The effect re-runs when `isHistoryParsed` changes, so the audit happens once it's loaded.
		if (isHistoryParsed === "parsed") {
			// Every repeating task outside ignored folders (not only visible ones), so late
			// completions are logged too. Ignored folders (e.g. templates) are never audited.
			const penalties = await auditTasks(tasks.filter(byIgnore(settings)), historyRows, {
				updateTask,
				addHistoryRow,
				settings,
			});

			for (const { task, count, change } of penalties) {
				const deadlines = count > 1 ? `${count} missed deadlines` : "Missed deadline";
				new Notice(`${deadlines}: '${task.body}'. You lost: ${formatCoins(-change)}`);
			}
		}

		return tasks.filter(byToday(historyRows, settings));
	}

	const filterAndSortTasks = (tasks: ReadonlyArray<Task>): Array<Task> => {
		let tasksCopy: Array<Task> = tasks.concat();

		const shouldIgnore =
			!filters.note.value && !filters.shouldShowCurrentNoteTasks.value;

		if (shouldIgnore) {
			tasksCopy = tasksCopy.filter(byIgnore(settings));
		}

		const filteredTasks = tasksCopy
			.filter(
				byNote(
					filters.note.value,
					filters.shouldShowCurrentNoteTasks.value,
					workspace,
				),
			)
			.filter(byStatus(filters.status.value))
			.filter(byTag(filters.tags.value, filters.onlyThisTags.value))
			.filter(bySearch(filters.search.value));

		const { sortByType, sortByOrder, shouldSortAfterLimit } = sorting;

		const isDescendingAny =
			sortByType.value === "any" && sortByOrder.value === "descending";

		const sortAndLimit = (list: Array<Task>): Array<Task> =>
			isDescendingAny
				? list.reverse().slice(0, filters.limit.value)
				: list
					.sort(sortBy(sortByType.value, sortByOrder.value))
					.slice(0, filters.limit.value);

		const limitAndSort = (list: Array<Task>): Array<Task> =>
			isDescendingAny
				? list.slice(0, filters.limit.value).reverse()
				: list
					.slice(0, filters.limit.value)
					.sort(sortBy(sortByType.value, sortByOrder.value));

		const filteredAndSortedTasks = shouldSortAfterLimit.value
			? limitAndSort(filteredTasks)
			: sortAndLimit(filteredTasks);

		return filteredAndSortedTasks;
	};

	/**
	 * Load tasks from sessionStorage and apply filters and sorting.
	 */
	function watchUITaskList(): void {
		React.useEffect(() => {
			// A newer run of this effect replaces this one: drop its results if they arrive late.
			let isStale = false;
			const showTasks = (list: Array<Task>): void => {
				if (!isStale) {
					setTasks(list);
				}
			};

			const loadTasks = async (): Promise<void> => {
				const tasksJSON = sessionStorage.getItem(
					GamifiedTasksConstants.sessionTasks,
				);

				if (tasksJSON) {
					const tasksInVanilla: Array<Task> = JSON.parse(tasksJSON);

					if (filters.recur.value) {
						const allRecurringTasks = tasksInVanilla.filter(byRecurrance);
						const todayTasks = await getTodayTasks(allRecurringTasks);
						const filteredList = filterAndSortTasks(todayTasks);

						showTasks(filteredList);
					} else if (filters?.showByCondition.value) {
						const tasksBySuccessCondition = await filterBySuccessCondition(tasksInVanilla);
						const filteredList = filterAndSortTasks(tasksBySuccessCondition);

						showTasks(filteredList);
					} else {
						const filteredList = filterAndSortTasks(tasksInVanilla);

						showTasks(filteredList);
					}
				}
			};

			loadTasks();

			const handleActiveFile = (): void => {
				const tFile = workspace.getActiveFile();
				setActiveFile(tFile);
			};

			workspace.on("active-leaf-change", handleActiveFile);
			return (): void => {
				isStale = true;
				workspace.off("active-leaf-change", handleActiveFile);
			};
		}, [
			...Object.values(filters).map(({ value }) => value),
			...Object.values(sorting).map(({ value }) => value),
			activeFile,
			shouldUpdateUI,
			isHistoryParsed,
		]);
	}

	return { tasks, watchUITaskList, forceUpdateUITaskList };
}
