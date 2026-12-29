import { Choice, pick } from '../../shared/ui/choice-links';

/** The orders of a list of posts, for `<app-choice-links>`. */
export const POST_SORTS = [
  { label: 'New', value: 'new' },
  { label: 'Hot', value: 'hot' },
  { label: 'Top', value: 'top' },
  { label: 'Rising', value: 'rising' },
] as const satisfies readonly Choice[];

export const POST_TIMES = [
  { label: 'Hour', value: 'hour' },
  { label: 'Day', value: 'day' },
  { label: 'Week', value: 'week' },
  { label: 'Month', value: 'month' },
  { label: 'Year', value: 'year' },
  { label: 'All time', value: 'all' },
] as const satisfies readonly Choice[];

/** The order in the query of a page. The API takes a time with `sort=top` only. */
export function readPostOrder(sortParam: string | undefined, timeParam: string | undefined) {
  const sort = pick(POST_SORTS, sortParam, 'new');
  return { sort, time: pick(POST_TIMES, sort === 'top' ? timeParam : undefined, 'all') };
}
