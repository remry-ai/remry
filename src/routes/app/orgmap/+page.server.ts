// The org map is the People page now; old links land there, on the same view.
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) =>
  redirect(301, url.searchParams.get('view') === 'work' ? '/app/people?view=work' : '/app/people');
