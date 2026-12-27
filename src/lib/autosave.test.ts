import { autosave } from './autosave';

const blank = { title: '', html: '', plain: '' };
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('coalesces typing and uses the newest title and body', () => {
  const write = jest.fn();
  const draft = autosave(blank, write, jest.fn());
  for (let i = 0; i < 100; i++) {
    draft.update({ html: String(i) });
    jest.advanceTimersByTime(10);
  }
  draft.update({ title: 'new' });
  jest.advanceTimersByTime(349);
  expect(write).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(write).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledWith({ ...blank, title: 'new', html: '99' });
});

test('immediate exit cancels stale timers and isolates notes', () => {
  const write = jest.fn();
  const a = autosave(blank, (value) => write('a', value), jest.fn());
  const b = autosave(blank, (value) => write('b', value), jest.fn());
  a.update({ title: 'A' });
  a.dispose();
  b.update({ title: 'B' });
  b.flush();
  jest.runAllTimers();
  expect(write.mock.calls).toEqual([
    ['a', { ...blank, title: 'A' }],
    ['b', { ...blank, title: 'B' }],
  ]);
});

test('failed flush retries the newest draft only', () => {
  const write = jest.fn().mockImplementationOnce(() => {
    throw Error('disk full');
  });
  const failed = jest.fn();
  const session = autosave(blank, write, failed);
  session.update({ title: 'old' });
  expect(session.flush()).toBe(false);
  session.update({ title: 'new' });
  jest.runAllTimers();
  expect(write).toHaveBeenCalledTimes(2);
  expect(write).toHaveBeenLastCalledWith({ ...blank, title: 'new' });
  expect(failed).toHaveBeenCalledTimes(1);
});

test('bounded retries leave a failed draft available for manual flush', () => {
  const write = jest.fn((): void => {
    throw Error('locked');
  });
  const session = autosave(blank, write, jest.fn());
  session.update({ title: 'retry' });
  jest.runAllTimers();
  expect(write).toHaveBeenCalledTimes(4);
  write.mockImplementationOnce(() => {});
  expect(session.flush()).toBe(true);
  expect(write).toHaveBeenLastCalledWith({ ...blank, title: 'retry' });
});

test('bounds the write delay for continuous typing', () => {
  const write = jest.fn();
  const draft = autosave(blank, write, jest.fn());
  for (let i = 0; i < 200; i++) {
    draft.update({ html: String(i) });
    jest.advanceTimersByTime(10);
  }
  expect(write).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledWith({ ...blank, html: '199' });
});
