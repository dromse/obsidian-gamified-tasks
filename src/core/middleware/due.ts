import { Middleware, Task } from "../types";
import { cleanBody, findByRegex } from "@utils/middleware";

const parse = (task: Task): Task => {
	// Regex to capture day and optional time (e.g., "sun 14:00")
	const regex = /#due\/(\w+(?:\s+\d{2}:\d{2})?)/;

	const match = findByRegex(regex, task);

	if (!match) {
		return task;
	}

	const newBody = cleanBody(regex, task);

	return { ...task, due: match[1], body: newBody };
};

const stringify = (task: Task): string =>
	task.due ? ` #due/${task.due}` : "";

export default { parse, stringify } as Middleware;
