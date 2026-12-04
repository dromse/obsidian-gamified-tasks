import { Task } from '@core/types';
import type { HistoryRow } from '@hooks/useHistory';
import dueMiddleware from '../src/core/middleware/due';
import everyMiddleware from '../src/core/middleware/every';
import penaltyMiddleware from '../src/core/middleware/penalty';
import completedAtMiddleware from '../src/core/middleware/completedAt';
import {
  assessDeadline,
  auditTasks,
  AuditHistoryRow,
  DeadlineRowTypeValue,
  formatDeadlineRowTitle,
  getDeadlineWindow,
  getEffectiveStatus,
  normalizeDue,
  parseCompletedAt,
  parseDeadlineRowTitle,
  parseEvery,
  parseSchedule,
  formatSchedule,
  resetAuditMemory,
  DeadlinePenalty,
  LedgerEntry,
} from '../src/utils/deadline';
import assert from 'node:assert';
import { beforeEach, describe, it } from 'node:test';
import { moment } from 'obsidian';

const FMT = 'YYYY-MM-DD HH:mm';
const at = (s: string): moment.Moment => moment(s, FMT);
/** Wednesday 2026-12-02 12:00 local time. */
const NOW = at('2026-12-02 12:00');
/** The Friday deadline that passed before NOW. */
const PREV_FRI = '2026-11-27 23:59';

/** Defaults to a weekly task due on Friday: `#every/week #due/fri`. */
const task = (over: Partial<Task> = {}): Task => ({
  path: 'test.md',
  lineContent: '- [ ] Task',
  lineNumber: 0,
  body: 'Task',
  status: 'todo',
  every: 'week',
  due: 'fri',
  ...over,
});

const row = (type: DeadlineRowTypeValue, date: string, detail?: string): HistoryRow => ({
  title: formatDeadlineRowTitle({ type, detail, taskBody: 'Task' }),
  change: 0,
  date,
});

/** Weekly Friday task tracked on the Saturday after the 11-20 deadline, so only PREV_FRI is open. */
const TRACKED_FRI = [row('deadline_tracked', '2026-11-21 09:00', 'week fri')];
/** Daily task (end of day) tracked before the 11-28 deadline: 11-28 … 12-01 are open at NOW. */
const TRACKED_DAILY = [row('deadline_tracked', '2026-11-28 09:00', 'day')];

const stamp = (date: string, time: string): string => `✅ [[${date}|${date} | ${time}]]`;

/**
 * Ledger rows of an assessment as plain strings: `missed_deadline x2 @ <deadline>` for
 * met/missed rows, `deadline_tracked <schedule> @ <now>` for tracking rows.
 */
const rowsOf = (t: Task, history: Array<HistoryRow>, now = NOW): Array<string> =>
  assessDeadline(t, history, { now }).rows.map((r) => {
    const detail = r.type === 'deadline_tracked' ? ` ${r.detail}` : (r.count ?? 1) > 1 ? ` x${r.count}` : '';
    return `${r.type}${detail} @ ${r.date.format(FMT)}`;
  });

describe('schedule syntax', () => {
  it('parses #every/ periods with an optional interval', () => {
    assert.deepStrictEqual(parseEvery('week'), { unit: 'week', interval: 1 });
    assert.deepStrictEqual(parseEvery('3Month'), { unit: 'month', interval: 3 });
    for (const bad of ['0day', 'fortnight', 'weekly', '', undefined]) {
      assert.strictEqual(parseEvery(bad), null, String(bad));
    }
  });

  it('accepts only the #due/ values that fit the period', () => {
    assert.strictEqual(normalizeDue('1800', 'day'), '1800');
    assert.strictEqual(normalizeDue('FRI/1400', 'week'), 'fri/1400');
    assert.strictEqual(normalizeDue('fri', '2week'), 'fri');
    assert.strictEqual(normalizeDue('05/0930', 'month'), '5/0930');
    assert.strictEqual(normalizeDue('end/1700', '3month'), 'end/1700');

    const mismatched: Array<[string, string | undefined]> = [
      ['fri', 'day'], ['15', 'week'], ['1800', 'week'], ['1800', 'month'], ['fri', 'month'],
      ['fri', undefined], ['fri/2500', 'week'], ['32', 'month'], ['0', 'month'], ['fri 14:00', 'week'],
    ];
    for (const [due, every] of mismatched) {
      assert.strictEqual(normalizeDue(due, every), null, `${due} with ${every}`);
    }
  });

  it('formats schedules canonically', () => {
    assert.strictEqual(formatSchedule(parseSchedule('2week', 'fri/1400')!), '2week fri/1400');
    assert.strictEqual(formatSchedule(parseSchedule('month', undefined)!), 'month');
    assert.strictEqual(parseSchedule(undefined, 'fri'), null);
  });
});

describe('middlewares', () => {
  const parse = (body: string): Task => {
    const withEvery = everyMiddleware.parse({ ...task({ body, every: undefined, due: undefined }) }, undefined as any);
    return dueMiddleware.parse(withEvery, undefined as any);
  };

  it('parse both tags and remove them from the body', () => {
    assert.deepStrictEqual(
      [parse('Call mom #every/week #due/Fri/1400 today'), parse('Pay rent #every/month #due/end'), parse('Stretch #every/day #due/0700')]
        .map((t) => [t.every, t.due, t.body]),
      [['week', 'fri/1400', 'Call mom today'], ['month', 'end', 'Pay rent'], ['day', '0700', 'Stretch']],
    );
  });

  it('normalize #every/', () => {
    assert.strictEqual(parse('A #every/1Week').every, 'week');
    assert.strictEqual(parse('A #every/fortnight').every, 'fortnight');
  });

  it('leave a #due/ that does not fit #every/ in the body', () => {
    for (const body of ['A #due/fri', 'A #every/day #due/fri', 'A #every/week #due/15', 'A #every/week #due/fri/2500']) {
      const t = parse(body);
      assert.strictEqual(t.due, undefined, body);
      assert.ok(t.body.includes('#due/'), body);
    }
  });

  it('parse #penalty as a whole tag only', () => {
    const p = (body: string): Task => penaltyMiddleware.parse(task({ body }), undefined as any);
    assert.deepStrictEqual([p('Run #penalty #every/day').penalty, p('Run #penalty #every/day').body], [true, 'Run #every/day']);
    assert.deepStrictEqual([p('Run #penalty').penalty, p('Run #penalty').body], [true, 'Run']);
    for (const body of ['Run #penalty-free', 'Run #penalty/x', 'Run']) {
      assert.deepStrictEqual([p(body).penalty, p(body).body], [undefined, body], body);
    }
    assert.strictEqual(penaltyMiddleware.stringify(task({ penalty: true }), undefined as any), ' #penalty');
    assert.strictEqual(penaltyMiddleware.stringify(task(), undefined as any), '');
  });

  it('stringify back to tags', () => {
    assert.strictEqual(dueMiddleware.stringify(task({ due: 'end/1700' }), undefined as any), ' #due/end/1700');
    assert.strictEqual(dueMiddleware.stringify(task({ due: '' }), undefined as any), '');
  });

  it('keep the completion stamp of a task that was already done', () => {
    const done = task({ status: 'done', completedAt: stamp('2026-11-26', '18:00') });
    assert.strictEqual(completedAtMiddleware.stringify(done, {} as any), ' ' + stamp('2026-11-26', '18:00'));
    assert.strictEqual(completedAtMiddleware.stringify({ ...done, status: 'todo' }, {} as any), '');
  });
});

describe('getDeadlineWindow', () => {
  const win = ([every, due]: [string, string?], now: string, since?: string): Array<string> => {
    const w = getDeadlineWindow(task({ every, due }), at(now), since ? at(since) : undefined)!;
    return [w.beforePrevious, w.previous, w.next].map((m) => m.format(FMT));
  };

  it('daily', () => {
    assert.deepStrictEqual(win(['day', undefined], '2026-12-02 12:00'), ['2026-11-30 23:59', '2026-12-01 23:59', '2026-12-02 23:59']);
    assert.deepStrictEqual(win(['day', '0900'], '2026-12-02 12:00'), ['2026-12-01 09:00', '2026-12-02 09:00', '2026-12-03 09:00']);
    // A deadline at exactly now counts as passed.
    assert.deepStrictEqual(win(['day', '0000'], '2026-12-02 00:00'), ['2026-12-01 00:00', '2026-12-02 00:00', '2026-12-03 00:00']);
  });

  it('weekly, on a weekday or at the end of the week', () => {
    assert.deepStrictEqual(win(['week', 'sun'], '2026-12-02 12:00'), ['2026-11-22 23:59', '2026-11-29 23:59', '2026-12-06 23:59']);
    assert.deepStrictEqual(win(['week', 'wed/1400'], '2026-12-02 12:00'), ['2026-11-18 14:00', '2026-11-25 14:00', '2026-12-02 14:00']);
    // No #due/: the end of the week (Saturday with the default `en` locale).
    assert.deepStrictEqual(win(['week', undefined], '2026-12-02 12:00'), ['2026-11-21 23:59', '2026-11-28 23:59', '2026-12-05 23:59']);
  });

  it('monthly on a fixed day, moved to the last day in shorter months', () => {
    assert.deepStrictEqual(win(['month', '15'], '2026-12-02 12:00'), ['2026-10-15 23:59', '2026-11-15 23:59', '2026-12-15 23:59']);
    assert.deepStrictEqual(win(['month', '31'], '2026-03-10 12:00'), ['2026-01-31 23:59', '2026-02-28 23:59', '2026-03-31 23:59']);
    assert.deepStrictEqual(win(['month', '31'], '2026-05-01 12:00'), ['2026-03-31 23:59', '2026-04-30 23:59', '2026-05-31 23:59']);
  });

  it('monthly at the end of the month, across leap years and the turn of the year', () => {
    assert.deepStrictEqual(win(['month', 'end/1700'], '2028-02-10 12:00'), ['2027-12-31 17:00', '2028-01-31 17:00', '2028-02-29 17:00']);
    assert.deepStrictEqual(win(['month', undefined], '2027-01-05 12:00'), ['2026-11-30 23:59', '2026-12-31 23:59', '2027-01-31 23:59']);
  });

  it('intervals count from the first deadline after tracking started', () => {
    // Every other Friday, tracked on Mon 11-16: Fridays 11-20, 12-04, 12-18, …
    assert.deepStrictEqual(win(['2week', 'fri'], '2026-12-02 12:00', '2026-11-16 09:00'), ['2026-11-06 23:59', '2026-11-20 23:59', '2026-12-04 23:59']);
    // Tracked on Mon 11-23 instead: Fridays 11-27, 12-11, …
    assert.deepStrictEqual(win(['2week', 'fri'], '2026-12-02 12:00', '2026-11-23 09:00'), ['2026-11-13 23:59', '2026-11-27 23:59', '2026-12-11 23:59']);
    // Quarterly at the end of the month, tracked in January: Jan, Apr, Jul, Oct, Jan …
    assert.deepStrictEqual(win(['3month', 'end'], '2026-12-02 12:00', '2026-01-10 09:00'), ['2026-07-31 23:59', '2026-10-31 23:59', '2027-01-31 23:59']);
    // Every 3 days at 09:00, far from the start of tracking: Jan 2 + 3k days (Dec 1 is Jan 2 + 333).
    assert.deepStrictEqual(win(['3day', '0900'], '2026-12-02 12:00', '2026-01-01 10:00'), ['2026-11-28 09:00', '2026-12-01 09:00', '2026-12-04 09:00']);
  });

  it('keeps the wall-clock time across daylight-saving changes', () => {
    for (const now of ['2026-03-08 12:00', '2026-03-29 12:00', '2026-10-25 12:00', '2026-11-01 12:00']) {
      for (const m of win(['day', '0900'], now)) {
        assert.strictEqual(m.slice(11), '09:00', `${now}: ${m}`);
      }
    }
  });

  it('returns null for tasks that do not repeat', () => {
    assert.strictEqual(getDeadlineWindow(task({ every: undefined }), NOW), null);
    assert.strictEqual(getDeadlineWindow(task({ every: 'fortnight' }), NOW), null);
  });
});

describe('parseCompletedAt', () => {
  it('reads the built-in stamps', () => {
    assert.strictEqual(parseCompletedAt(stamp('2026-12-01', '14:00'))!.format(FMT), '2026-12-01 14:00');
    assert.strictEqual(
      parseCompletedAt('✅ [2026-12-01 | 08:30](Daily/2026-12-01.md)')!.format(FMT),
      '2026-12-01 08:30',
    );
  });

  it('reads a custom completedAtFormat', () => {
    const settings = { completedAtFormat: '[done] DD.MM.YYYY HH:mm' };
    assert.strictEqual(parseCompletedAt('done 01.12.2026 07:15', settings)!.format(FMT), '2026-12-01 07:15');
  });

  it('returns null when there is no date', () => {
    assert.strictEqual(parseCompletedAt(undefined), null);
    assert.strictEqual(parseCompletedAt('✅ yesterday'), null);
  });
});

describe('ledger row titles', () => {
  it('round-trip type, detail and task body', () => {
    const cases = [
      { type: 'deadline_tracked', detail: '2week fri/1400', taskBody: 'Pay rent' },
      { type: 'missed_deadline', detail: 'x4', taskBody: 'Water plants' },
      { type: 'deadline_met', taskBody: 'Task [with] brackets' },
    ] as const;
    for (const r of cases) {
      assert.deepStrictEqual(parseDeadlineRowTitle(formatDeadlineRowTitle(r)), r);
    }
  });

  it('ignores other rows', () => {
    assert.strictEqual(parseDeadlineRowTitle('[other] Task'), null);
    assert.strictEqual(parseDeadlineRowTitle('Task'), null);
  });
});

describe('assessDeadline', () => {
  it('keeps the status of tasks that do not repeat, and of denied, delayed or archived tasks', () => {
    assert.strictEqual(getEffectiveStatus(task({ every: undefined, status: 'doing' }), [], { now: NOW }), 'doing');
    for (const status of ['denied', 'delay', 'archive'] as const) {
      assert.deepStrictEqual(assessDeadline(task({ status }), TRACKED_FRI, { now: NOW }), { status, rows: [], reset: false });
    }
  });

  it('starts tracking a new task, recording its schedule, without judging past deadlines', () => {
    const t = task({ due: 'fri/1400' });
    assert.strictEqual(getEffectiveStatus(t, [], { now: NOW }), 'todo');
    assert.deepStrictEqual(rowsOf(t, []), ['deadline_tracked week fri/1400 @ 2026-12-02 12:00']);
  });

  it('restarts tracking when the schedule changes', () => {
    const history = [row('deadline_tracked', '2026-11-01 09:00', 'day')];
    assert.deepStrictEqual(rowsOf(task(), history), ['deadline_tracked week fri @ 2026-12-02 12:00']);
    assert.strictEqual(getEffectiveStatus(task(), history, { now: NOW }), 'todo');
  });

  it('uses only the latest tracking row and this task\'s rows', () => {
    const history = [
      row('deadline_tracked', '2026-10-01 09:00', 'week fri'),
      row('deadline_tracked', '2026-11-01 09:00', 'day'),
      ...TRACKED_FRI,
      { ...row('deadline_met', PREV_FRI), title: formatDeadlineRowTitle({ type: 'deadline_met', taskBody: 'Other task' }) },
    ];
    assert.deepStrictEqual(rowsOf(task(), history), [`missed_deadline @ ${PREV_FRI}`]);
  });

  it('logs a single missed deadline', () => {
    const r = assessDeadline(task(), TRACKED_FRI, { now: NOW });
    assert.strictEqual(r.status, 'missed');
    assert.strictEqual(r.reset, false);
    assert.deepStrictEqual(rowsOf(task(), TRACKED_FRI), [`missed_deadline @ ${PREV_FRI}`]);
    // Without a counter, a missed `doing` task keeps its status: only the ledger changes.
    assert.strictEqual(assessDeadline(task({ status: 'doing' }), TRACKED_FRI, { now: NOW }).reset, false);
  });

  it('treats #every/ without #due/ as due at the end of each period', () => {
    const t = task({ due: undefined });
    const history = [row('deadline_tracked', '2026-11-22 09:00', 'week')];
    // The week ending Sat 11-28 passed without the task.
    assert.deepStrictEqual(rowsOf(t, history), ['missed_deadline @ 2026-11-28 23:59']);
  });

  it('logs several missed deadlines in one row, dated at the latest', () => {
    assert.deepStrictEqual(rowsOf(task({ every: 'day', due: undefined }), TRACKED_DAILY), ['missed_deadline x4 @ 2026-12-01 23:59']);
  });

  it('only opens deadlines after the last recorded one', () => {
    const history = [...TRACKED_DAILY, row('missed_deadline', '2026-11-29 23:59', 'x2')];
    assert.deepStrictEqual(rowsOf(task({ every: 'day', due: undefined }), history), ['missed_deadline x2 @ 2026-12-01 23:59']);
  });

  it('only counts every N-th deadline for intervals', () => {
    // Every other Friday, tracked Mon 11-16: the 11-20 deadline is the only one passed.
    const t = task({ every: '2week' });
    const history = [row('deadline_tracked', '2026-11-16 09:00', '2week fri')];
    assert.deepStrictEqual(rowsOf(t, history), ['missed_deadline @ 2026-11-20 23:59']);
  });

  it('marks the one deadline whose cycle holds the completion as met', () => {
    const t = task({ every: 'day', due: undefined, status: 'done', completedAt: stamp('2026-11-29', '10:00') });
    const r = assessDeadline(t, TRACKED_DAILY, { now: NOW });
    assert.strictEqual(r.status, 'stale');
    assert.strictEqual(r.reset, true);
    assert.deepStrictEqual(rowsOf(t, TRACKED_DAILY), ['deadline_met @ 2026-11-29 23:59', 'missed_deadline x3 @ 2026-12-01 23:59']);
  });

  it('falls back to the latest completion row in history when there is no stamp', () => {
    const t = task({ status: 'done' });
    const history = [...TRACKED_FRI, { title: 'Task', change: 4, date: '2026-11-26 18:00' }];
    const r = assessDeadline(t, history, { now: NOW });
    assert.strictEqual(r.status, 'stale');
    assert.deepStrictEqual(r.rows.map((x) => x.type), ['deadline_met']);
  });

  it('ignores the history fallback when the latest row is a return', () => {
    const t = task({ status: 'done' });
    const history = [
      ...TRACKED_FRI,
      { title: 'Task', change: 4, date: '2026-11-26 18:00' },
      { title: 'Task', change: -4, date: '2026-11-26 19:00' },
    ];
    assert.deepStrictEqual(assessDeadline(t, history, { now: NOW }), { status: 'done', rows: [], reset: false });
  });

  it('logs nothing once the previous deadline is recorded', () => {
    assert.strictEqual(getEffectiveStatus(task(), [...TRACKED_FRI, row('missed_deadline', PREV_FRI)], { now: NOW }), 'todo');
  });

  it('treats a completion in the current cycle as done', () => {
    const history = [...TRACKED_FRI, row('deadline_met', PREV_FRI)];
    const t = task({ status: 'done', completedAt: stamp('2026-12-01', '09:00') });
    assert.deepStrictEqual(assessDeadline(t, history, { now: NOW }), { status: 'done', rows: [], reset: false });
  });

  it('logs the deadline as missed when the task was completed late', () => {
    const t = task({ status: 'done', completedAt: stamp('2026-11-28', '09:00') });
    const r = assessDeadline(t, TRACKED_FRI, { now: NOW });
    assert.strictEqual(r.status, 'done');
    assert.strictEqual(r.reset, false);
    assert.deepStrictEqual(rowsOf(t, TRACKED_FRI), [`missed_deadline @ ${PREV_FRI}`]);
  });

  it('closes a cycle completed on time as met and starts a new one', () => {
    const t = task({ status: 'done', completedAt: stamp('2026-11-26', '18:00') });
    const r = assessDeadline(t, TRACKED_FRI, { now: NOW });
    assert.strictEqual(r.status, 'stale');
    assert.strictEqual(r.reset, true);
    assert.deepStrictEqual(rowsOf(t, TRACKED_FRI), [`deadline_met @ ${PREV_FRI}`]);
  });

  it('handles monthly deadlines', () => {
    const t = task({ every: 'month', due: 'end/1700' });
    const history = [row('deadline_tracked', '2026-09-15 09:00', 'month end/1700')];
    assert.deepStrictEqual(rowsOf(t, history), ['missed_deadline x3 @ 2026-11-30 17:00']);
  });

  it('leaves done tasks with no completion time anywhere alone', () => {
    assert.deepStrictEqual(assessDeadline(task({ status: 'done' }), TRACKED_FRI, { now: NOW }), { status: 'done', rows: [], reset: false });
  });

  it('resets a newly tracked task completed in an earlier cycle', () => {
    const t = task({ status: 'done', completedAt: stamp('2026-11-20', '10:00') });
    const r = assessDeadline(t, [], { now: NOW });
    assert.strictEqual(r.status, 'stale');
    assert.strictEqual(r.reset, true);
  });
});

describe('counter tasks', () => {
  const daily = (over: Partial<Task>): Task => task({ every: 'day', due: undefined, ...over });
  const missedRow = (t: Task): LedgerEntry | undefined => assessDeadline(t, TRACKED_DAILY, { now: NOW }).rows.find((r) => r.type === 'missed_deadline');

  it('with a goal: progress counts toward the oldest deadline, later ones miss the whole goal', () => {
    const missed = missedRow(daily({ status: 'doing', counter: { current: 6, goal: 10 } }))!;
    assert.strictEqual(missed.count, 4);
    assert.strictEqual(missed.steps, 4 + 10 * 3);
  });

  it('with a goal: missing steps never go below 0 or above the goal', () => {
    assert.strictEqual(missedRow(daily({ status: 'doing', counter: { current: -3, goal: 10 } }))!.steps, 40);
  });

  it('without a goal: one step or more meets the oldest deadline', () => {
    const t = daily({ status: 'doing', counter: { current: 2 } });
    assert.deepStrictEqual(rowsOf(t, TRACKED_DAILY), ['deadline_met @ 2026-11-28 23:59', 'missed_deadline x3 @ 2026-12-01 23:59']);
    assert.strictEqual(missedRow(t)!.steps, 3);
  });

  it('without a goal: at 0 every deadline is missed', () => {
    assert.strictEqual(missedRow(daily({ counter: { current: 0 } }))!.steps, 4);
  });

  it('without a goal: a single deadline met with progress starts a fresh cycle', () => {
    const history = [row('deadline_tracked', '2026-12-01 09:00', 'day')];
    const r = assessDeadline(daily({ status: 'doing', counter: { current: 1 } }), history, { now: NOW });
    assert.deepStrictEqual(r.rows.map((x) => x.type), ['deadline_met']);
    assert.strictEqual(r.status, 'doing');
    assert.strictEqual(r.reset, true);
  });

  describe('steps made after the latest deadline', () => {
    const price = { difficulties: [{ name: 'easy', price: 4 }] };
    /** Two steps (+4 each) logged this morning, after the 12-01 deadline. */
    const stepsToday = [
      { title: 'Task', change: 4, date: '2026-12-02 10:00' },
      { title: 'Task', change: 4, date: '2026-12-02 11:00' },
    ];
    /** One step logged before the 12-01 deadline: it belongs to an open deadline. */
    const stepYesterday = { title: 'Task', change: 4, date: '2026-12-01 20:00' };
    const history = [...stepsToday, stepYesterday, ...TRACKED_DAILY];
    const counter = daily({ status: 'doing', difficulty: 'easy', counter: { current: 7, goal: 10 } });

    it('do not count toward the open deadlines', () => {
      const r = assessDeadline(counter, history, { now: NOW, settings: price });
      // 7 - 2 = 5 steps toward the oldest deadline.
      assert.strictEqual(r.rows.find((x) => x.type === 'missed_deadline')!.steps, 5 + 30);
    });

    it('are kept after the reset', () => {
      const r = assessDeadline(counter, history, { now: NOW, settings: price });
      assert.deepStrictEqual([r.reset, r.statusAfterReset, r.counterAfterReset], [true, 'doing', 2]);
    });

    it('are ignored without a difficulty, as there are no step rows to read', () => {
      const r = assessDeadline({ ...counter, difficulty: undefined }, history, { now: NOW, settings: price });
      assert.deepStrictEqual([r.statusAfterReset, r.counterAfterReset], ['todo', 0]);
    });

    it('need no reset when the counter only holds them', () => {
      const r = assessDeadline({ ...counter, counter: { current: 2, goal: 10 } }, history, { now: NOW, settings: price });
      assert.strictEqual(r.reset, false);
    });
  });

  it('a completed counter uses its completion time; other deadlines miss the whole goal', () => {
    const t = daily({ status: 'done', counter: { current: 10, goal: 10 }, completedAt: stamp('2026-11-29', '10:00') });
    const r = assessDeadline(t, TRACKED_DAILY, { now: NOW });
    assert.deepStrictEqual(r.rows.map((x) => [x.type, x.steps]), [['deadline_met', undefined], ['missed_deadline', 30]]);
  });
});

describe('auditTasks', () => {
  beforeEach(() => resetAuditMemory());

  const settings = { difficulties: [{ name: 'easy', price: 4 }] };
  /** A 4-point task tagged `#penalty`. */
  const strict = { difficulty: 'easy', penalty: true };

  type RunOptions = { settings?: object; canWrite?: boolean };
  type RunResult = { rows: Array<AuditHistoryRow>; updates: Array<Task>; updateOptions: Array<unknown>; penalties: Array<DeadlinePenalty> };

  const run = async (t: Task, history: Array<HistoryRow>, { settings: s = settings, canWrite = true }: RunOptions = {}): Promise<RunResult> => {
    const rows: Array<AuditHistoryRow> = [];
    const updates: Array<Task> = [];
    const updateOptions: Array<unknown> = [];
    const penalties = await auditTasks([t], history, {
      now: NOW,
      settings: s,
      addHistoryRow: async (r) => {
        if (canWrite) rows.push(r);
        return canWrite;
      },
      updateTask: async (_t, n, o) => { updates.push(n); updateOptions.push(o); },
    });
    return { rows, updates, updateOptions, penalties };
  };

  /** Rows are dated when written (NOW); met/missed rows carry their deadline in the title. */
  const MISSED_PREV_FRI = `[missed_deadline due ${PREV_FRI}] Task`;

  it('logs once, even if history has not been reloaded', async () => {
    const first = await run(task(), TRACKED_FRI, { settings: {} });
    const second = await run(task(), TRACKED_FRI, { settings: {} });
    assert.deepStrictEqual(first.rows, [{ title: MISSED_PREV_FRI, change: 0, date: '2026-12-02 12:00' }]);
    assert.strictEqual(second.rows.length, 0);
  });

  it('tracks new tasks once, with their schedule', async () => {
    const first = await run(task({ every: 'day', due: '0900' }), []);
    const second = await run(task({ every: 'day', due: '0900' }), []);
    assert.deepStrictEqual(first.rows, [{ title: '[deadline_tracked day 0900] Task', change: 0, date: '2026-12-02 12:00' }]);
    assert.strictEqual(second.rows.length, 0);
  });

  it('logs met and resets a task completed last cycle', async () => {
    const t = task({ status: 'done', completedAt: stamp('2026-11-26', '18:00') });
    const { rows, updates } = await run(t, TRACKED_FRI);
    assert.deepStrictEqual(rows.map((r) => r.title), [`[deadline_met due ${PREV_FRI}] Task`]);
    assert.deepStrictEqual(updates.map((u) => [u.status, u.completedAt]), [['todo', undefined]]);
  });

  it('skips tasks that do not repeat', async () => {
    assert.strictEqual((await run(task({ every: undefined }), [])).rows.length, 0);
  });

  it('costs the price once per missed deadline', async () => {
    const { rows, penalties } = await run(task(strict), TRACKED_FRI);
    assert.deepStrictEqual(rows, [{ title: MISSED_PREV_FRI, change: -4, date: '2026-12-02 12:00' }]);
    assert.strictEqual(penalties[0].change, -4);
  });

  it('costs the price times the number of deadlines in one row', async () => {
    const t = task({ every: 'day', due: undefined, ...strict });
    const { rows, penalties } = await run(t, [...TRACKED_DAILY, row('missed_deadline', '2026-11-28 23:59')]);
    assert.deepStrictEqual(rows, [{ title: '[missed_deadline x3 due 2026-12-01 23:59] Task', change: -12, date: '2026-12-02 12:00' }]);
    assert.deepStrictEqual(penalties.map((p) => [p.count, p.change]), [[3, -12]]);
  });

  it('costs the price of each missing counter step', async () => {
    const t = task({ every: 'day', due: undefined, ...strict, status: 'doing', counter: { current: 6, goal: 10 } });
    const { rows, updates } = await run(t, TRACKED_DAILY);
    assert.strictEqual(rows[0].change, -(4 + 30) * 4);
    assert.deepStrictEqual(updates.map((u) => [u.status, u.counter]), [['todo', { current: 0, goal: 10 }]]);
  });

  it('charges nothing without #penalty, without a difficulty, or when the deadline was met', async () => {
    assert.strictEqual((await run(task({ difficulty: 'easy' }), TRACKED_FRI)).rows[0].change, 0);
    resetAuditMemory();
    assert.strictEqual((await run(task({ penalty: true }), TRACKED_FRI)).rows[0].change, 0);
    resetAuditMemory();
    const met = await run(task({ ...strict, status: 'done', completedAt: stamp('2026-11-26', '18:00') }), TRACKED_FRI);
    assert.deepStrictEqual(met.rows.map((r) => r.change), [0]);
    assert.strictEqual(met.penalties.length, 0);
  });

  it('never charges new tasks for past deadlines', async () => {
    const { rows } = await run(task(strict), []);
    assert.deepStrictEqual(rows.map((r) => [r.title, r.change]), [['[deadline_tracked week fri] Task', 0]]);
  });

  it('reads the deadline from the title of rows it wrote', async () => {
    const first = await run(task(), TRACKED_FRI, { settings: {} });
    resetAuditMemory();
    // History reloaded: the row is dated NOW, but closes the PREV_FRI deadline.
    const second = await run(task(), [...TRACKED_FRI, ...first.rows.map((r) => ({ ...r, date: r.date! }))], { settings: {} });
    assert.strictEqual(second.rows.length, 0);
    assert.strictEqual(getEffectiveStatus(task(), [...TRACKED_FRI, { title: MISSED_PREV_FRI, change: 0, date: '2026-12-02 12:00' }], { now: NOW }), 'todo');
  });

  it('stops, and remembers nothing, when history cannot be written', async () => {
    const failed = await run(task({ ...strict, status: 'doing' }), TRACKED_FRI, { canWrite: false });
    assert.deepStrictEqual([failed.rows.length, failed.updates.length, failed.penalties.length], [0, 0, 0]);
    // Once history is available, the deadline is still open and gets logged.
    const retried = await run(task({ ...strict, status: 'doing' }), TRACKED_FRI);
    assert.deepStrictEqual(retried.rows.map((r) => r.title), [MISSED_PREV_FRI]);
  });

  it('forgets written rows once the history contains them', async () => {
    const first = await run(task(), TRACKED_FRI, { settings: {} });
    const written = first.rows.map((r) => ({ ...r, date: r.date! }));
    // The reloaded history shows the row: nothing more to log.
    assert.strictEqual((await run(task(), [...TRACKED_FRI, ...written], { settings: {} })).rows.length, 0);
    // The user then deletes it from the file: the deadline is logged again.
    assert.deepStrictEqual((await run(task(), TRACKED_FRI, { settings: {} })).rows.map((r) => r.title), [MISSED_PREV_FRI]);
  });

  it('rounds the amount to cents', async () => {
    const t = task({ every: 'day', due: undefined, difficulty: 'trivial', penalty: true, counter: { current: 0 } });
    const { rows } = await run(t, [...TRACKED_DAILY, row('missed_deadline', '2026-11-28 23:59')], {
      settings: { difficulties: [{ name: 'trivial', price: 0.1 }] },
    });
    // 0.1 × 3 is 0.30000000000000004 in floating point.
    assert.strictEqual(rows[0].change, -0.3);
  });

  it('logs once when two audits start at the same time', async () => {
    const rows: Array<AuditHistoryRow> = [];
    const opts = {
      now: NOW,
      settings: {},
      addHistoryRow: async (r: AuditHistoryRow): Promise<boolean> => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        rows.push(r);
        return true;
      },
      updateTask: async (): Promise<void> => undefined,
    };
    await Promise.all([auditTasks([task()], TRACKED_FRI, opts), auditTasks([task()], TRACKED_FRI, opts)]);
    assert.deepStrictEqual(rows.map((r) => r.title), [MISSED_PREV_FRI]);
  });

  it('keeps a missed doing task as it is when it has no counter', async () => {
    const { rows, updates } = await run(task({ status: 'doing' }), TRACKED_FRI, { settings: {} });
    assert.deepStrictEqual([rows.map((r) => r.title), updates.length], [[MISSED_PREV_FRI], 0]);
  });

  it('leaves YAML bindings alone when resetting', async () => {
    const t = task({ status: 'done', completedAt: stamp('2026-11-26', '18:00') });
    const { updateOptions } = await run(t, TRACKED_FRI);
    assert.deepStrictEqual(updateOptions, [{ ignore: { bind: true } }]);
  });
});
