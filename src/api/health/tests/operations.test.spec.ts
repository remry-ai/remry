import { describe, it, expect, vi } from 'vitest';
import { getStatus } from '../operations';
import pkg from '../../../../package.json';

const reg = (query: () => Promise<unknown>) => ({
  prisma: { $queryRaw: query } as never,
  now: () => new Date('2026-11-29T00:00:00Z'),
  logger: { warn: vi.fn() } as never
});

describe('getStatus', () => {
  it('reports the version in package.json, the one releases are built from', async () => {
    const status = await getStatus(reg(async () => [1]));
    expect(status).toMatchObject({ ok: true, database: 'up', version: pkg.version });
    expect(status.version).not.toBe('0.0.1');
  });

  it('says so when the database is down', async () => {
    const status = await getStatus(reg(async () => { throw new Error('locked'); }));
    expect(status).toMatchObject({ ok: false, database: 'down' });
  });
});
