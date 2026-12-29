import type { PageServerLoad } from './$types';
import { error } from '@sveltejs/kit';
import { requireRoute } from '$lib/modules/guard';
import { trpc } from '$shared/trpc/client';
import { exportFormatOf, printBrandingChoice } from '$lib/doc/print-options';
import { isProActive, NO_LICENSE } from '$shared/types/license';

export const load: PageServerLoad = async ({ params, url, fetch, locals }) => {
  // Print pages skip the /app layout, which guards the rest.
  requireRoute(locals.notebook, url.pathname);
  const client = trpc(fetch);
  const [page, brandings, license] = await Promise.all([
    client.page.get.query({ id: params.id }),
    client.branding.list.query(),
    client.license.status.query()
  ]);
  if (!page.ok) error(404, 'Page not found');
  // Plain PDF export is free; a branding and its letterhead are Remry Pro.
  const pro = isProActive(license.ok ? license.value : NO_LICENSE);
  const choice = printBrandingChoice(url.searchParams, brandings.ok ? brandings.value : [], pro);
  const branding = choice.options.brandingId ? await client.branding.get.query({ id: choice.options.brandingId }) : null;
  return {
    page: page.value,
    format: exportFormatOf(url.searchParams),
    brandings: choice.brandings,
    options: choice.options,
    brandingLocked: choice.brandingLocked,
    branding: branding?.ok ? branding.value : null
  };
};
