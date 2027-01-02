import {
  normalizeText,
  readBlanks,
} from '../../play-learn/utils/play-learn-text.util';
import type {
  CilsPart,
  CilsResponse,
  CilsSetContent,
} from '../types/cils-exam.type';
import { CilsSkill } from '../types/cils-exam.type';
import { hideExample } from './cils-cloze.util';
import { CILS_RESPONSE_TYPES } from './cils-response.util';

export const MAX_PART_SCORE = 6;
const MODULE_PASS_MARK = 7;
const TOTAL_PASS_MARK = 28;

interface AnsweredPart {
  skill: CilsSkill;
  part: CilsPart;
  content: CilsSetContent;
  response: CilsResponse | null;
}

const sameWord = (first: string, second: string): boolean =>
  normalizeText(first).toLowerCase() === normalizeText(second).toLowerCase();

/** Right or wrong for every question of a listening or reading part. */
const markAnswers = ({
  skill,
  part,
  content,
  response,
}: AnsweredPart): boolean[] => {
  if (skill === CilsSkill.LISTENING) {
    const choices = response?.choices as (number | null)[] | undefined;
    return (content.questions as { correctIndex: number }[]).map(
      (question, position) => choices?.[position] === question.correctIndex,
    );
  }
  if (part === 1) {
    const words = response?.words as string[] | undefined;
    return readBlanks(hideExample(content.passage as string)).map(
      (answer, position) => sameWord(words?.[position] ?? '', answer),
    );
  }
  const matches = response?.matches as (number | null)[] | undefined;
  return (content.texts as { key: string }[]).map(
    (text, position) => matches?.[position] === text.key.charCodeAt(0) - 65,
  );
};

/** 0 to 6, or null when the AI has to mark it. */
export const scoreWithoutAi = (answered: AnsweredPart): number | null => {
  const { skill, part, response } = answered;
  if (skill === CilsSkill.LISTENING || skill === CilsSkill.READING) {
    const marks = markAnswers(answered);
    return (marks.filter(Boolean).length / marks.length) * MAX_PART_SCORE;
  }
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

/** Every module needs 7 of 12, and the exam 28 of 48. */
export const getExamResult = (moduleScores: Record<CilsSkill, number>) => {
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
