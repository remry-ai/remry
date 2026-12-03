// MarkdownRenderer's charts when the content changes in place (an edit popup's save, a reload
// after a save, moving between wiki pages, which reuses the component). Charts replace the code
// blocks {@html} put there, and before 0.24.6 {@html} couldn't take its own nodes out after that:
// the old content stayed beside the new, with a chart drawn twice.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushSync, mount, unmount, tick } from 'svelte';

// As the real one does, minus the canvas jsdom hasn't got: each chart's code block becomes a chart.
vi.mock('$lib/chart/chart-render', () => ({
  mountCharts: (container: HTMLElement) => {
    for (const code of container.querySelectorAll('pre > code.language-chart')) {
      const wrapper = document.createElement('div');
      wrapper.className = 'chart-block';
      code.parentElement!.replaceWith(wrapper);
    }
    return [];
  }
}));
vi.mock('$lib/ui/default-branding', () => ({ defaultBranding: () => null }));

const { default: MarkdownRenderer } = await import('../MarkdownRenderer.svelte');
const { rendererProps } = await import('./renderer-props.svelte');

const CHART = '```chart\n{"type":"bar","labels":["A"],"series":[{"label":"x","values":[1]}]}\n```';

/** Lets the renderer's frame and font wait pass and its charts draw. */
const settle = async (): Promise<void> => {
  flushSync();
  for (let i = 0; i < 3; i++) {
    await tick();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  flushSync();
};

/** What's shown, block by block: a chart, or a tag and its text. */
const blocks = (target: HTMLElement): string[] =>
  [...target.querySelector('.md-rendered')!.children].map((el) =>
    el.classList.contains('chart-block') ? 'chart' : `${el.tagName.toLowerCase()}:${el.textContent?.trim()}`);

describe('MarkdownRenderer', () => {
  let target: HTMLElement;
  let component: ReturnType<typeof mount>;

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
    target = document.createElement('div');
    document.body.append(target);
  });

  afterEach(() => {
    unmount(component);
    target.remove();
    vi.unstubAllGlobals();
  });

  it.each([
    ['first', `${CHART}\n\nBrief`, `${CHART}\n\nBrief, edited`, ['chart', 'p:Brief, edited']],
    ['last', `Brief\n\n${CHART}`, `Brief, edited\n\n${CHART}`, ['p:Brief, edited', 'chart']],
    ['alone', CHART, `Brief\n\n${CHART}`, ['p:Brief', 'chart']]
  ])('shows only the new content when it changes, with a chart %s', async (_where, before, after, expected) => {
    rendererProps.content = before;
    component = mount(MarkdownRenderer, { target, props: rendererProps });
    await settle();
    rendererProps.content = after;
    await settle();
    expect(blocks(target)).toEqual(expected);
  });
});
