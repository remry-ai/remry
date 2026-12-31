// Routes /nb/<name>/<action> to that notebook's Durable Object. The hosted design puts
// the login check and the customer id in front of this; the spike has neither.
export { NotebookDO } from './notebook-do';

interface Env {
  readonly NOTEBOOK: DurableObjectNamespace<import('./notebook-do').NotebookDO>;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const [, nb, name, action] = new URL(request.url).pathname.split('/');
    if (nb !== 'nb' || !name || !action) return new Response('Not found', { status: 404 });
    const stub = env.NOTEBOOK.get(env.NOTEBOOK.idFromName(name));
    const started = Date.now();
    let body: unknown;
    if (action === 'report') body = await stub.report();
    else if (action === 'fkprobe') body = await stub.foreignKeyProbe();
    else if (action === 'import') body = await stub.importRows(await request.json());
    else if (action === 'transactions') body = await stub.transactions();
    else if (action === 'call') {
      const { path, input } = (await request.json()) as { path: string; input: unknown };
      body = await stub.call(path, input);
    } else return new Response('Not found', { status: 404 });
    return Response.json({ wallMs: Date.now() - started, body });
  }
};
