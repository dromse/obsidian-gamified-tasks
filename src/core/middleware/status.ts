import { Middleware, Status, Task } from "../types";
import { cleanBody, findByRegex } from "@utils/middleware";
import { StatusKeys, StatusMarkdown } from "@core/consts";

const parse = (task: Task): Task => {
	const regex = /- \[(.)\]/;

	const match = findByRegex(regex, task);

	if (!match) {
		return task;
	}

	const newBody = cleanBody(regex, task);

	const status = StatusKeys.find(
		(key) => StatusMarkdown[key as Status] === match[1],
	);

	return { ...task, status, body: newBody } as Task;
};

const stringify = (task: Task): string => {
	const status = task.status || 'todo';
	if (status === 'archive') {
		return `- ${StatusMarkdown[status]}`
	}

	return `- [${StatusMarkdown[status]}]`
}

export default { parse, stringify } as Middleware;
