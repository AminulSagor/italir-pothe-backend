import type { PlayLearnStudentType } from '../constants/play-learn-student-types.constant';
import type {
  PlayLearnAnswerValue,
  PlayLearnQuestionContent,
} from '../types/play-learn.type';
import { normalizeText } from './play-learn-text.util';

const sameList = <T>(first: T[], second: T[]): boolean =>
  first.length === second.length &&
  first.every((value, position) => value === second[position]);

/** Names of the parts the app left out. */
export const readMissingParts = (
  solution: PlayLearnAnswerValue,
  answer: PlayLearnAnswerValue,
): string[] =>
  Object.keys(solution).filter(
    (key) => answer[key as keyof PlayLearnAnswerValue] === undefined,
  );

/** Correct only when every part is right. */
export const isCorrectAnswer = (
  type: PlayLearnStudentType,
  content: PlayLearnQuestionContent,
  solution: PlayLearnAnswerValue,
  answer: PlayLearnAnswerValue,
): boolean =>
  (solution.index === undefined || solution.index === answer.index) &&
  (solution.indexes === undefined ||
    sameList(solution.indexes, answer.indexes ?? [])) &&
  (solution.texts === undefined ||
    sameList(
      solution.texts.map(normalizeText),
      (answer.texts ?? []).map(normalizeText),
    )) &&
  (solution.text === undefined ||
    Boolean(type.acceptsText?.(content, answer.text ?? '')));
