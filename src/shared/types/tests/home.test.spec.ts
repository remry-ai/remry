import { describe, it, expect } from 'vitest';
import { homeTodoSortCookie, resolveHomeTodoSort } from '../home';

describe('resolveHomeTodoSort', () => {
  it('uses the sort asked for, and remembers it when it is new', () => {
    expect(resolveHomeTodoSort('priority', undefined)).toEqual({ sort: 'priority', remember: 'priority' });
    expect(resolveHomeTodoSort('created', 'priority')).toEqual({ sort: 'created', remember: 'created' });
    expect(resolveHomeTodoSort('status', 'priority')).toEqual({ sort: 'status', remember: 'status' });
  });

  it('does not write the cookie again for the sort already remembered', () => {
    expect(resolveHomeTodoSort('priority', 'priority')).toEqual({ sort: 'priority', remember: null });
  });

  it('falls back to the remembered sort, then to status', () => {
    expect(resolveHomeTodoSort(null, 'created')).toEqual({ sort: 'created', remember: null });
    expect(resolveHomeTodoSort(null, undefined)).toEqual({ sort: 'status', remember: null });
    expect(resolveHomeTodoSort(null, 'nonsense')).toEqual({ sort: 'status', remember: null });
  });

  it('keeps one cookie per notebook', () => {
    expect(homeTodoSortCookie('work')).not.toBe(homeTodoSortCookie('home'));
  });
});
