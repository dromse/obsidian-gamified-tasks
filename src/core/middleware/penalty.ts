import { Middleware, Task } from "../types";

/** `#penalty` as a whole tag: not `#penalty/x` or `#penalty-free`. */
const regex = /#penalty(?=\s|$)/;

/** `#penalty`: missed deadlines of this repeating task cost points (see `auditTasks`). */
const parse = (task: Task): Task => {
	const match = task.body.match(regex);

	if (!match || match.index === undefined) {
		return task;
	}

	const before = task.body.slice(0, match.index);
	const after = task.body.slice(match.index + match[0].length).replace(/^\s/, "");

	return { ...task, penalty: true, body: (before + after).trim() };
};

const stringify = (task: Task): string => (task.penalty ? " #penalty" : "");

export default { parse, stringify } as Middleware;
