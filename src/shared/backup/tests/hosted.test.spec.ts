import { describe, it, expect } from 'vitest';
import { hostedTarget } from '../targets/hosted.server';

const SERVICE = 'https://backup.example/api';

interface Call { readonly url: string; readonly method: string; readonly body: unknown }

/** A fake service and bucket: signs URLs as https://bucket.example/<method>/<name>. */
const fakeFetch = (calls: Call[], store: Map<string, Buffer>, refuse?: string): typeof fetch =>
  (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url === SERVICE) {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push({ url, method, body });
      if (refuse) return new Response(JSON.stringify({ error: refuse }), { status: 402 });
      if (body['action'] === 'list') {
        const objects = [...store.keys()].filter((k) => k.startsWith(String(body['prefix'])))
          .map((name) => ({ name, size: store.get(name)?.length ?? 0, modifiedAt: '2026-12-01T00:00:00Z' }));
        return Response.json({ objects, cursor: null });
      }
      const names = body['names'] as string[];
      return Response.json({ urls: names.map((n) => `https://bucket.example/${String(body['method'])}/${n}`) });
    }
    calls.push({ url, method, body: null });
    const name = url.replace(/^https:\/\/bucket\.example\/[A-Z]+\//, '');
    if (method === 'PUT') {
      store.set(name, Buffer.from(init?.body as Uint8Array));
      return new Response(null, { status: 200 });
    }
    if (method === 'DELETE') {
      store.delete(name);
      return new Response(null, { status: 204 });
    }
    const bytes = store.get(name);
    return bytes ? new Response(new Uint8Array(bytes)) : new Response('missing', { status: 404 });
  }) as typeof fetch;

describe('hostedTarget', () => {
  it('sends only the license key and names to the service, and the bytes straight to the bucket', async () => {
    const calls: Call[] = [];
    const store = new Map<string, Buffer>();
    const target = hostedTarget('WN1.key', fakeFetch(calls, store), SERVICE);

    expect((await target.put('objects/abc', Buffer.from('sealed'))).ok).toBe(true);
    const sign = calls[0];
    expect(sign?.body).toEqual({ license: 'WN1.key', action: 'sign', method: 'PUT', names: ['objects/abc'] });
    expect(calls[1]).toMatchObject({ url: 'https://bucket.example/PUT/objects/abc', method: 'PUT' });

    const got = await target.get('objects/abc');
    expect(got.ok && got.value?.toString()).toBe('sealed');
    const missing = await target.get('objects/none');
    expect(missing.ok && missing.value).toBeNull();

    const listed = await target.list('objects/');
    expect(listed.ok && listed.value.map((o) => o.name)).toEqual(['objects/abc']);

    expect((await target.remove(['objects/abc'])).ok).toBe(true);
    expect(store.size).toBe(0);
  });

  it('says why the service refused', async () => {
    const target = hostedTarget('WN1.key', fakeFetch([], new Map(), 'Your Remry Pro license has expired.'), SERVICE);
    const put = await target.put('objects/abc', Buffer.from('x'));
    expect(put.ok).toBe(false);
    if (!put.ok) expect(put.error.message).toContain('license has expired');
  });

  it('refuses names outside its folder', async () => {
    const target = hostedTarget('WN1.key', fakeFetch([], new Map()), SERVICE);
    expect((await target.put('../x', Buffer.from('x'))).ok).toBe(false);
  });
});
