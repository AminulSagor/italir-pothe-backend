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

/** Empties every [blank], so the answer does not reach the student. */
export const hideBlanks = (text: string): string => text.replace(BLANK, '[]');

/** One spelling for the same letters, apostrophes and spaces. */
export const normalizeText = (text: string): string =>
  text
    .normalize('NFC')
    .replace(/[‘’`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** For typed answers: capital letters and punctuation do not count. */
export const normalizeTyped = (text: string): string =>
  normalizeText(
    normalizeText(text)
      .replace(/[.,;:!?…"“”«»()[\]–—]/g, ' ')
      .toLowerCase(),
  );

/** A random order that is never the original one. */
export const shuffle = <T>(values: T[]): T[] => {
  if (new Set(values).size < 2) return [...values];
  const result = [...values];
  do {
    for (let last = result.length - 1; last > 0; last -= 1) {
      const other = Math.floor(Math.random() * (last + 1));
      [result[last], result[other]] = [result[other], result[last]];
    }
  } while (result.every((value, position) => value === values[position]));
  return result;
};
