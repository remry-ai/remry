import { describe, expect, it } from 'vitest';
import { outsideContactIds } from './outside';

const p = (id: string, leadId: string | null = null) => ({ id, leadId });
const g = (external: boolean, ...ids: string[]) => ({ external, members: ids.map((personId) => ({ personId })) });

describe('outsideContactIds', () => {
  it('takes people only in external groups off the chart', () => {
    const ids = outsideContactIds([p('sam'), p('ana'), p('lee')], [g(true, 'sam', 'ana'), g(false, 'lee')]);
    expect([...ids].sort()).toEqual(['ana', 'sam']);
  });

  it('keeps anyone with a place in the org: an internal group, a lead or a report', () => {
    const persons = [p('team'), p('led', 'boss'), p('boss'), p('alone')];
    const groups = [g(true, 'team', 'led', 'boss', 'alone'), g(false, 'team')];
    expect([...outsideContactIds(persons, groups)]).toEqual(['alone']);
  });

  it('leaves people in no external group alone, and ignores someone leading themselves', () => {
    expect([...outsideContactIds([p('a'), p('b', 'b')], [g(true, 'b')])]).toEqual(['b']);
  });
});
