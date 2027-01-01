const BLANK = /\[([^[\]]+)\]/g;

/** "Vorrei un [caffè]" gives ["caffè"]. */
export const readBlanks = (text: string): string[] =>
  [...text.matchAll(BLANK)].map((match) => match[1].trim());

/** True for an empty "[]" or a bracket without its partner. */
export const hasBrokenBlanks = (text: string): boolean =>
  /[[\]]/.test(text.replace(BLANK, '')) ||
  readBlanks(text).some((word) => !word);

export const splitWords = (text: string): string[] =>
  text.split(/\s+/).filter(Boolean);

export const hasDuplicates = (values: string[]): boolean =>
  new Set(values.map((value) => value.trim().toLowerCase())).size !==
  values.length;

/** Removes the [blank] and **bold** marks used in the admin forms. */
export const plainText = (text: string): string =>
  text
    .replace(/\*\*|[[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
