import { Middleware, Task } from "../types";
import { findByRegex } from "@utils/middleware";
import { normalizeDue } from "@utils/deadline";

/**
 * Matches a whole `#due/...` tag, e.g. `#due/1800`, `#due/fri/1400`, `#due/end/1700`.
 * Tags can only contain letters, digits, `_`, `-` and `/`, so the match stops at anything else.
 *
 * The value must fit the task's `#every/` period (parsed earlier, see `middlewares`):
 * a time for days, a weekday for weeks, a day of month or `end` for months.
 */
const regex = /#due\/([\w/-]+)/;

const parse = (task: Task): Task => {
	const match = findByRegex(regex, task);

	if (!match || match.index === undefined) {
		return task;
	}

	const due = normalizeDue(match[1], task.every);

	// Invalid, or doesn't fit `#every/` (or there is none): leave the tag in the text so the user can see and fix it.
	if (!due) {
		return task;
	}

	const before = task.body.slice(0, match.index);
	const after = task.body.slice(match.index + match[0].length).replace(/^\s/, "");
	const newBody = (before + after).trim();

	return { ...task, due, body: newBody };
};

const stringify = (task: Task): string =>
	task.due ? ` #due/${task.due}` : "";

export default { parse, stringify } as Middleware;
