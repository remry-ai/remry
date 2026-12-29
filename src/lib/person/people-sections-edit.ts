// Changes to the People page's list of shown sections. Pure.

/** Shows a section, at the end, or hides it. */
export const toggleKey = (shown: readonly string[], key: string): readonly string[] =>
  shown.includes(key) ? shown.filter((k) => k !== key) : [...shown, key];

/** Moves a section up (-1) or down (1) one place; the ends stay put. */
export const moveKey = (shown: readonly string[], key: string, by: -1 | 1): readonly string[] => {
  const from = shown.indexOf(key);
  const to = from + by;
  if (from === -1 || to < 0 || to >= shown.length) return shown;
  const next = shown.filter((k) => k !== key);
  return [...next.slice(0, to), key, ...next.slice(to)];
};
