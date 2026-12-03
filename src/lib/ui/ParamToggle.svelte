<script lang="ts">
  import { page } from '$app/state';

  // Buttons joined into one control, for switching a page between views whose
  // choice lives in one query parameter (`?view=map`). Like ParamSelect, the
  // default removes the parameter and an unknown value shows as the default.
  // Each button is a link, so it works before hydration and opens in a new tab.
  interface Option {
    readonly id: string;
    readonly name: string;
  }

  interface Props {
    readonly param: string;
    readonly options: readonly Option[];
    readonly defaultValue: string;
    readonly ariaLabel: string;
    /**
     * The choice in effect when the server remembers one the URL doesn't name (the home Todos
     * sort): shown as current, and every choice, the default too, is then written to the URL so
     * the server can tell a new pick from none.
     */
    readonly value?: string;
  }

  const { param, options, defaultValue, ariaLabel, value }: Props = $props();

  const current = $derived.by(() => {
    const asked = page.url.searchParams.get(param) ?? value ?? null;
    return asked !== null && options.some((option) => option.id === asked) ? asked : defaultValue;
  });

  // The default leaves the parameter out, unless the server remembers a choice (`value`): then
  // leaving it out would bring that back, so the default is written too.
  const hrefFor = (choice: string): string => {
    const url = new URL(page.url);
    if (choice === defaultValue && value === undefined) url.searchParams.delete(param);
    else url.searchParams.set(param, choice);
    return `${url.pathname}${url.search}`;
  };
</script>

<div class="segmented" role="group" aria-label={ariaLabel} data-sveltekit-noscroll data-sveltekit-keepfocus data-sveltekit-replacestate>
  {#each options as option (option.id)}
    <a class="btn sm" href={hrefFor(option.id)} aria-current={option.id === current ? 'true' : undefined}>{option.name}</a>
  {/each}
</div>
