import {
  normalizeText,
  readBlanks,
} from '../../play-learn/utils/play-learn-text.util';
import type {
  CilsModuleScores,
  CilsPart,
  CilsResponse,
  CilsSetContent,
} from '../types/cils-exam.type';
import { CILS_SKILL_ORDER, CilsSkill } from '../types/cils-exam.type';
import { hideExample } from './cils-cloze.util';
import { CILS_RESPONSE_TYPES } from './cils-response.util';

export const MAX_PART_SCORE = 6;
export const MAX_MODULE_SCORE = 12;
export const MAX_TOTAL_SCORE = 48;
export const MODULE_PASS_MARK = 7;
export const TOTAL_PASS_MARK = 28;

interface MarkedPart {
  skill: CilsSkill;
  part: CilsPart;
  score: number | null;
  adminScore: number | null;
}

interface AnsweredPart {
  skill: CilsSkill;
  part: CilsPart;
  content: CilsSetContent;
  response: CilsResponse | null;
}

export interface CilsReviewedAnswer {
  question: string;
  correct: string;
  /** Empty when the student left it open. */
  given: string;
  isCorrect: boolean;
}

const sameWord = (first: string, second: string): boolean =>
  normalizeText(first).toLowerCase() === normalizeText(second).toLowerCase();

/** Right or wrong for every question of a listening or reading part. */
export const reviewAnswers = ({
  skill,
  part,
  content,
  response,
}: AnsweredPart): CilsReviewedAnswer[] => {
  if (skill === CilsSkill.LISTENING) {
    const choices = response?.choices as (number | null)[] | undefined;
    return (
      content.questions as {
        question: string;
        options: string[];
        correctIndex: number;
      }[]
    ).map(({ question, options, correctIndex }, position) => {
      const chosen = choices?.[position] ?? null;
      return {
        question,
        correct: options[correctIndex],
        given: chosen === null ? '' : options[chosen],
        isCorrect: chosen === correctIndex,
      };
    });
  }
  if (part === 1) {
    const words = response?.words as string[] | undefined;
    return readBlanks(hideExample(content.passage as string)).map(
      (answer, position) => {
        const given = words?.[position] ?? '';
        return {
          question: `Spazio ${position + 1}`,
          correct: answer,
          given,
          isCorrect: sameWord(given, answer),
        };
      },
    );
  }
  const matches = response?.matches as (number | null)[] | undefined;
  const continuations = content.continuations as string[];
  return (content.texts as { prompt: string; key: string }[]).map(
    ({ prompt, key }, position) => {
      const correctIndex = key.charCodeAt(0) - 65;
      const chosen = matches?.[position] ?? null;
      return {
        question: prompt,
        correct: continuations[correctIndex],
        given: chosen === null ? '' : continuations[chosen],
        isCorrect: chosen === correctIndex,
      };
    },
  );
};

/**
 * 0 to 6, or null when the AI has to mark it. An empty speaking part is also
 * null, because its recording can still arrive after the exam.
 */
export const scoreWithoutAi = (answered: AnsweredPart): number | null => {
  const { skill, part, response } = answered;
  if (skill === CilsSkill.LISTENING || skill === CilsSkill.READING) {
    const answers = reviewAnswers(answered);
    const correct = answers.filter((answer) => answer.isCorrect).length;
    return (correct / answers.length) * MAX_PART_SCORE;
  }
  if (skill === CilsSkill.SPEAKING) return null;
  const isEmpty =
    !response || CILS_RESPONSE_TYPES[skill][part].isEmpty(response);
  return isEmpty ? 0 : null;
};

/**
 * 0 to 12. Rounded once, after adding the two parts, and .5 goes up. The
 * inner step keeps 6.4999999 from being read as less than 6.5.
 */
export const getModuleScore = (partScores: [number, number]): number =>
  Math.round(Math.round((partScores[0] + partScores[1]) * 1000) / 1000);

/** The mark that counts. */
export const getMark = (part: MarkedPart): number | null =>
  part.adminScore ?? part.score;

/** Throws while a part has no mark. */
export const getModuleScores = (parts: MarkedPart[]): CilsModuleScores => {
  const markOf = (skill: CilsSkill, number: CilsPart): number => {
    const part = parts.find(
      (item) => item.skill === skill && item.part === number,
    );
    const mark = part ? getMark(part) : null;
    if (mark === null) throw new Error(`${skill} part ${number} has no mark.`);
    return mark;
  };
  return Object.fromEntries(
    CILS_SKILL_ORDER.map((skill) => [
      skill,
      getModuleScore([markOf(skill, 1), markOf(skill, 2)]),
    ]),
  ) as CilsModuleScores;
};

/** Every module needs 7 of 12, and the exam 28 of 48. */
export const getExamResult = (moduleScores: CilsModuleScores) => {
  const total = Object.values(moduleScores).reduce(
    (sum, score) => sum + score,
    0,
  );
  const failedSkills = Object.values(CilsSkill).filter(
    (skill) => moduleScores[skill] < MODULE_PASS_MARK,
  );
  return {
    total,
    failedSkills,
    passed: !failedSkills.length && total >= TOTAL_PASS_MARK,
  };
};
