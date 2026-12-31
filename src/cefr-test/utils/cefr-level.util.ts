import { CefrLevel } from '../types/cefr-test.type';

export const CEFR_LEVELS: readonly CefrLevel[] = [
  CefrLevel.A1,
  CefrLevel.A2,
  CefrLevel.B1,
  CefrLevel.B2,
  CefrLevel.C1,
  CefrLevel.C2,
];

export interface CefrPassMarks {
  roundOnePassMark: number;
  roundTwoPassMark: number;
  sameLevelPassMark: number;
}

/** 1 = A1 up to 6 = C2. There is no level below A1. */
const toNumber = (level: CefrLevel): number => CEFR_LEVELS.indexOf(level) + 1;

export const toCefrLevel = (value: number): CefrLevel =>
  CEFR_LEVELS[Math.min(6, Math.max(1, value)) - 1];

/** Harder after a pass, easier after a fail; A1 and C2 repeat at the ends. */
export const getRoundTwoLevel = (
  roundOneLevel: CefrLevel,
  roundOneCorrect: number,
  marks: CefrPassMarks,
): CefrLevel =>
  toCefrLevel(
    toNumber(roundOneLevel) +
      (roundOneCorrect >= marks.roundOnePassMark ? 1 : -1),
  );

export const getSkillLevel = (
  roundOneLevel: CefrLevel,
  roundOneCorrect: number,
  roundTwoCorrect: number,
  marks: CefrPassMarks,
): CefrLevel => {
  const start = toNumber(roundOneLevel);
  const passedOne = roundOneCorrect >= marks.roundOnePassMark;
  const passedTwo = roundTwoCorrect >= marks.roundTwoPassMark;

  if (passedOne && roundOneLevel === CefrLevel.C2) {
    return roundOneCorrect + roundTwoCorrect >= marks.sameLevelPassMark
      ? CefrLevel.C2
      : CefrLevel.C1;
  }
  if (passedOne) return toCefrLevel(passedTwo ? start + 1 : start);
  return toCefrLevel(passedTwo ? start - 1 : start - 2);
};

/** 40% speaking, 35% vocabulary, 25% grammar; at most one above speaking. */
export const getFinalLevel = (
  speaking: CefrLevel,
  vocabulary: CefrLevel,
  grammar: CefrLevel,
): CefrLevel => {
  // Whole numbers keep a score such as 2.5 from being rounded down.
  const score =
    40 * toNumber(speaking) + 35 * toNumber(vocabulary) + 25 * toNumber(grammar);
  const rounded = Math.floor((score + 50) / 100);
  return toCefrLevel(Math.min(rounded, toNumber(speaking) + 1));
};
