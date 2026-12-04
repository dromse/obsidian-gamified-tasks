import { useApp } from "@hooks/useApp";
import { useSettings } from "@hooks/useSettings";
import { getCurrentDateWithTime } from "@utils/date";
import { appendStartAndIgnoreFrontmatter, getFileLines } from "@utils/file";
import { TFile } from "obsidian";
import { useEffect, useState } from "react";
import { ParseState } from "@hooks/types";
import { DeadlineRowTypeValue, parseDeadlineRowTitle } from "@utils/deadline";

export type HistoryRow = {
	/** Title as written in the file, including any `[type] ` prefix. */
	title: string;
	change: number;
	date: string;
	/** Deadline ledger row type (`deadline_tracked`, `deadline_met`, `missed_deadline`), if any. */
	type?: DeadlineRowTypeValue;
	/** Deadline ledger rows: schedule (`deadline_tracked`) or `xN` count (`missed_deadline`). */
	detail?: string;
	/** For deadline ledger rows: the body of the task the row is about. */
	taskBody?: string;
};

export type AddHistoryRowType = {
	/** Row date in `YYYY-MM-DD HH:mm`; defaults to now. */
	date?: string;
	change: number;
	title: string;
};

export type UseHistoryReturn = {
	historyRows: Array<HistoryRow>;
	balance: number;
	isHistoryParsed: ParseState;
	/** Resolves `false` if the history file isn't loaded (nothing is written). */
	addHistoryRow: (newRow: AddHistoryRowType) => Promise<boolean>;
};

/** Hook for interacting with history list */
export default function useHistory(): UseHistoryReturn {
	const [isHistoryParsed, setIsHistoryParsed] =
		useState<ParseState>("parsing");

	const app = useApp();
	const settings = useSettings();

	const [historyRows, setHistoryRows] = useState<Array<HistoryRow>>([]);
	const [balance, setBalance] = useState(0);
	const [historyFile, setHistoryFile] = useState<TFile>();

	if (!app) {
		setIsHistoryParsed("error");

		return { historyRows, balance, isHistoryParsed, addHistoryRow };
	}

	const { vault } = app;

	/** Add history row on top of file */
	async function addHistoryRow({
		change,
		title,
		date,
	}: AddHistoryRowType): Promise<boolean> {
		const rowDate = date ?? getCurrentDateWithTime();
		const rowStr = `${change} | ${title} | ${rowDate}\n`;

		if (!historyFile) {
			return false;
		}

		await vault.process(historyFile, (data) =>
			appendStartAndIgnoreFrontmatter(data, rowStr),
		);
		setIsHistoryParsed("parsing");

		return true;
	}

	async function fetchHistory(): Promise<void> {
		if (settings) {
			const tFile = vault.getFileByPath(settings.pathToHistory);

			if (tFile) {
				const content = await vault.cachedRead(tFile);

				const history = parseHistory(content);
				const balance = calcBalance(history);

				setHistoryFile(tFile);
				setHistoryRows(history);
				setBalance(balance);

				setIsHistoryParsed("parsed");
			}
		}
	}

	useEffect(() => {
		fetchHistory();

		vault.on("modify", fetchHistory);
		return (): void => vault.off("modify", fetchHistory);
	}, []);

	return { historyRows, balance, isHistoryParsed, addHistoryRow };
}

/** Calculate balance based on history rows and fixed number to 0.00 */
function calcBalance(history: Array<HistoryRow>): number {
	return Number(
		history.reduce((acc, row) => acc += row.change, 0).toFixed(2),
	);
}

/**
 * Parse history from string which represents full file content
 * @param {string} content - full content with `\n` delimeters.
 *
 * @example
 * Parse
 * - Line in file: +1 | do a push up | 2024-01-01 12:00 -> { title: 'do a push up', change: 1, date: "2024-01-01 12:00" }
 * - Line in file: -1 | [missed_deadline] Task | 2024-01-01 12:00 -> { title: '[missed_deadline] Task', change: -1, date: "2024-01-01 12:00" }
 */
export function parseHistory(content: string): Array<HistoryRow> {
    // Regex: ^([+-]?\d+(?:\.\d+)?)\s*\|\s*(.*?)\s*\|\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})$
    const regex = /^([+-]?\d+(?:\.\d+)?)\s*\|\s*(.*?)\s*\|\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/;
    const lines = getFileLines(content);
    const history: Array<HistoryRow> = [];
    for (const line of lines) {
        const match = line.match(regex);
        if (match) {
            const deadlineRow = parseDeadlineRowTitle(match[2]);
            history.push({
                change: Number(match[1]),
                title: match[2],
                date: match[3],
                ...(deadlineRow ?? {}),
            });
        }
    }
    return history;
}
