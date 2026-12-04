import { Middleware, Task } from "../types";
import { cleanBody, findByRegex } from "@utils/middleware";
import { formatEvery, parseEvery } from "@utils/deadline";

const parse = (task: Task): Task => {
	const regex = /#every\/(\w+)/;

	const match = findByRegex(regex, task);

	if (!match) {
		return task;
	}

	const newBody = cleanBody(regex, task);

	// Canonical form when valid (`1Week` -> `week`); other values are kept as written.
	const period = parseEvery(match[1]);

	return { ...task, every: period ? formatEvery(period) : match[1], body: newBody };
};

const stringify = (task: Task): string =>
	task.every ? ` #every/${task.every}` : "";

export default { parse, stringify } as Middleware;
