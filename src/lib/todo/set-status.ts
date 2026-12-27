import { invalidateAll } from '$app/navigation';
import { trpc } from '$shared/trpc/client';
import { submit } from '$lib/ui/submit';
import type { TodoStatus } from './utils';

/** Saves a todo's status and reloads the page's data. Returns the error to show, or '' when it saved. */
export const setTodoStatus = async (id: string, status: TodoStatus): Promise<string> => {
  const outcome = await submit(() => trpc().todo.update.mutate({ id, status }));
  if (!outcome.ok) return outcome.error;
  await invalidateAll();
  return '';
};
