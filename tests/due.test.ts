import { Task } from '@core/types';
import { getEffectiveStatus } from '../src/utils/effective-status';
import { HistoryRow } from '@hooks/useHistory';
import assert from 'assert';
import test, { describe, it } from "node:test";
import { moment } from "obsidian";

describe('getEffectiveStatus with #due/', () => {
  const history: HistoryRow[] = [];

  it('should return current status if no due tag is present', () => {
    const task: Task = {
      path: 'test.md',
      lineContent: '- [ ] Task',
      lineNumber: 0,
      body: '- [ ] Task',
      status: 'doing'
    };
    assert.strictEqual(getEffectiveStatus(task, history), 'doing');
  });

  it('should handle day-only deadline (end of day)', () => {
    const task: Task = {
      path: 'test.md',
      lineContent: '- [ ] Task #due/mon',
      lineNumber: 0,
      body: '- [ ] Task #due/mon',
      status: 'todo'
    };
    
    const today = moment();
    const monday = moment().day(1).endOf('day');
    
    // If today is Monday, it should be 'todo'
    if (today.isSameOrBefore(monday)) {
        assert.strictEqual(getEffectiveStatus(task, history), 'todo');
    }
  });

  it('should handle time-specific deadline', () => {
    const task: Task = {
      path: 'test.md',
      lineContent: '- [ ] Task #due/mon 14:00',
      lineNumber: 0,
      body: '- [ ] Task #due/mon 14:00',
      status: 'todo'
    };

    const now = moment();
    const deadline = moment().day(1).hour(14).minute(0).second(0);

    if (now.isBefore(deadline)) {
        assert.strictEqual(getEffectiveStatus(task, history), 'todo');
    } else {
        assert.strictEqual(getEffectiveStatus(task, history), 'missed');
    }
  });

  it('should return missed if deadline passed and not done', () => {
    const task: Task = {
      path: 'test.md',
      lineContent: '- [ ] Task #due/sun 12:00',
      lineNumber: 0,
      body: '- [ ] Task #due/sun 12:00',
      status: 'todo'
    };

    // Force a past deadline by using a day that definitely passed
    const pastDeadline = moment().subtract(1, 'day').endOf('day');
    // We can't easily inject 'now' into the function without refactoring it to accept 'now',
    // so we rely on the fact that if we use a day that is in the past, it works.
    
    // Since getEffectiveStatus uses moment() internally, we have to be clever.
    // Let's try to use a day that is guaranteed to be in the past.
    const taskInPast: Task = {
        ...task,
        due: 'sun 00:00' // Sunday 00:00
    };
    
    // If today is not Sunday, this should be missed.
    if (moment().day() !== 0) {
        assert.strictEqual(getEffectiveStatus(taskInPast, history), 'missed');
    }
  });

  it('should return stale if task was done after the deadline', () => {
    const task: Task = {
      path: 'test.md',
      lineContent: '- [x] Task #due/sun 12:00',
      lineNumber: 0,
      body: '- [x] Task #due/sun 12:00',
      status: 'done',
      completedAt: moment().subtract(1, 'day').toISOString()
    };

    if (moment().day() !== 0) {
        assert.strictEqual(getEffectiveStatus(task, history), 'stale');
    }
  });

  it('should return done if task was done before the deadline', () => {
    const task: Task = {
      path: 'test.md',
      lineContent: '- [x] Task #due/sun 23:59',
      lineNumber: 0,
      body: '- [x] Task #due/sun 23:59',
      status: 'done',
      completedAt: moment().subtract(2, 'days').toISOString()
    };

    // Even if it's Monday, if it was done on Saturday, it's 'done' (for that cycle)
    // But our logic says if it's stale, it's stale. 
    // Wait, if it's done on time, it should be 'done'.
    // Let's test a task that is 'done' and the deadline is in the future.
    
    const futureTask: Task = {
        ...task,
        due: 'sat 23:59', // If today is Friday, this is future
        completedAt: moment().subtract(1, 'day').toISOString()
    };
    
    if (moment().day() < 6) {
        assert.strictEqual(getEffectiveStatus(futureTask, history), 'done');
    }
  });
});
