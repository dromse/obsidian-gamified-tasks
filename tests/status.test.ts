import statusMiddleware from '../src/core/middleware/status';
import { Task, Status } from '../src/core/types';
import assert from 'node:assert';
import { describe, it } from 'node:test';

describe('Status middleware', () => {
    describe('stringify', () => {
        it('should stringify todo status as "- [ ]"', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: '- [ ] Test task',
                lineNumber: 1,
                body: 'Test task',
                status: 'todo'
            };
            const result = statusMiddleware.stringify(task);
            assert.strictEqual(result, '- [ ]');
        });

        it('should stringify doing status as "- [/]"', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: '- [/] Test task',
                lineNumber: 1,
                body: 'Test task',
                status: 'doing'
            };
            const result = statusMiddleware.stringify(task);
            assert.strictEqual(result, '- [/]');
        });

        it('should stringify done status as "- [x]"', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: '- [x] Test task',
                lineNumber: 1,
                body: 'Test task',
                status: 'done'
            };
            const result = statusMiddleware.stringify(task);
            assert.strictEqual(result, '- [x]');
        });

        it('should stringify denied status as "- [-]"', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: '- [-] Test task',
                lineNumber: 1,
                body: 'Test task',
                status: 'denied'
            };
            const result = statusMiddleware.stringify(task);
            assert.strictEqual(result, '- [-]');
        });

        it('should stringify delay status as "- [?]"', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: '- [?] Test task',
                lineNumber: 1,
                body: 'Test task',
                status: 'delay'
            };
            const result = statusMiddleware.stringify(task);
            assert.strictEqual(result, '- [?]');
        });

        it('should stringify archive status as "- #gt-archive"', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: '- #gt-archive Test task',
                lineNumber: 1,
                body: 'Test task',
                status: 'archive'
            };
            const result = statusMiddleware.stringify(task);
            assert.strictEqual(result, '- #gt-archive');
        });

        it('should stringify undefined status as "- [ ]"', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: 'Test task',
                lineNumber: 1,
                body: 'Test task',
                status: undefined
            };
            const result = statusMiddleware.stringify(task);
            assert.strictEqual(result, '- [ ]');
        });
    });

    describe('parse', () => {
        it('should parse todo status', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: '- [ ] Test task',
                lineNumber: 1,
                body: '- [ ] Test task'
            };
            const result = statusMiddleware.parse(task);
            assert.strictEqual(result.status, 'todo');
            assert.strictEqual(result.body, 'Test task');
        });

        it('should parse doing status', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: '- [/] Test task',
                lineNumber: 1,
                body: '- [/] Test task'
            };
            const result = statusMiddleware.parse(task);
            assert.strictEqual(result.status, 'doing');
            assert.strictEqual(result.body, 'Test task');
        });

        it('should parse done status', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: '- [x] Test task',
                lineNumber: 1,
                body: '- [x] Test task'
            };
            const result = statusMiddleware.parse(task);
            assert.strictEqual(result.status, 'done');
            assert.strictEqual(result.body, 'Test task');
        });

        it('should parse denied status', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: '- [-] Test task',
                lineNumber: 1,
                body: '- [-] Test task'
            };
            const result = statusMiddleware.parse(task);
            assert.strictEqual(result.status, 'denied');
            assert.strictEqual(result.body, 'Test task');
        });

        it('should parse delay status', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: '- [?] Test task',
                lineNumber: 1,
                body: '- [?] Test task'
            };
            const result = statusMiddleware.parse(task);
            assert.strictEqual(result.status, 'delay');
            assert.strictEqual(result.body, 'Test task');
        });

        it('should leave archived lines unparsed', () => {
            // Archived lines have no checkbox; parseTasksFromFile never picks them up.
            const task: Task = {
                path: 'test.md',
                lineContent: '- #gt-archive Test task',
                lineNumber: 1,
                body: '- #gt-archive Test task'
            };
            const result = statusMiddleware.parse(task);
            assert.deepStrictEqual(result, task);
        });

        it('should return original task if no status found', () => {
            const task: Task = {
                path: 'test.md',
                lineContent: 'Test task',
                lineNumber: 1,
                body: 'Test task'
            };
            const result = statusMiddleware.parse(task);
            assert.deepStrictEqual(result, task);
        });
    });
});
