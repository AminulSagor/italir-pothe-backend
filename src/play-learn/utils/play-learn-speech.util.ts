import type { PlayLearnReviewPart } from '../types/play-learn.type';
import { splitWords } from './play-learn-text.util';

/**
 * The words that were said. Capital letters, punctuation, apostrophes and
 * accents do not count: speech to text can write them in different ways.
 */
const readWords = (text: string): string[] =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** lengths[i][j]: how many words of first[i..] and second[j..] are shared. */
const sharedLengths = (first: string[], second: string[]): number[][] => {
  const lengths = Array.from({ length: first.length + 1 }, () =>
    new Array<number>(second.length + 1).fill(0),
  );
  for (let i = first.length - 1; i >= 0; i -= 1) {
    for (let j = second.length - 1; j >= 0; j -= 1) {
      lengths[i][j] =
        first[i] === second[j]
          ? lengths[i + 1][j + 1] + 1
          : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  return lengths;
};

/** How much of the target was said in the right order, from 0 to 100. */
export const matchPercent = (said: string, target: string): number => {
  const first = readWords(said);
  const second = readWords(target);
  const longest = Math.max(first.length, second.length);
  return longest
    ? Math.floor((100 * sharedLengths(first, second)[0][0]) / longest)
    : 0;
};

export const includesWords = (said: string, expression: string): boolean => {
  const words = readWords(expression);
  return (
    !words.length ||
    ` ${readWords(said).join(' ')} `.includes(` ${words.join(' ')} `)
  );
};

/** What to take out of the answer, and what to add, to get the better one. */
export const compareTexts = (
  answer: string,
  better: string,
): PlayLearnReviewPart[] => {
  const first = splitWords(answer);
  const second = splitWords(better);
  const firstKeys = first.map((word) => readWords(word).join(' '));
  const secondKeys = second.map((word) => readWords(word).join(' '));
  const lengths = sharedLengths(firstKeys, secondKeys);

  const parts: PlayLearnReviewPart[] = [];
  const add = (state: PlayLearnReviewPart['state'], word: string) => {
    const last = parts.at(-1);
    if (last?.state === state) last.text += ` ${word}`;
    else parts.push({ state, text: word });
  };
  let i = 0;
  let j = 0;
  while (i < first.length || j < second.length) {
    if (
      i < first.length &&
      j < second.length &&
      firstKeys[i] === secondKeys[j]
    ) {
      add('same', second[j]);
      i += 1;
      j += 1;
    } else if (
      i < first.length &&
      (j === second.length || lengths[i + 1][j] >= lengths[i][j + 1])
    ) {
      add('removed', first[i]);
      i += 1;
    } else {
      add('added', second[j]);
      j += 1;
    }
  }
  return parts;
};
