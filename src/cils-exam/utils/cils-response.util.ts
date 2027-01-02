import { BadRequestException } from '@nestjs/common';

import { readBlanks } from '../../play-learn/utils/play-learn-text.util';
import type {
  CilsPart,
  CilsResponse,
  CilsSetContent,
  CilsSpeakingTurn,
} from '../types/cils-exam.type';
import { CilsSkill } from '../types/cils-exam.type';
import { hideExample } from './cils-cloze.util';

interface CilsResponseType {
  /** Throws when the answer does not fit the questions. */
  read: (raw: CilsResponse, content: CilsSetContent) => CilsResponse;
  /** True when there is nothing to mark. */
  isEmpty: (response: CilsResponse) => boolean;
}

const MAX_TEXT_LENGTH = 5000;
const MAX_TURNS = 200;
const MAX_TURN_LENGTH = 2000;

/** Speaking: where the picked situation or topic is kept. */
export const CILS_CHOICE_KEYS = { 1: 'roleIndex', 2: 'topicIndex' } as const;

const listOf = <T>(content: Record<string, unknown>, key: string) =>
  content[key] as T[];

const refuse = (message: string): never => {
  throw new BadRequestException(message);
};

const readIndex = (value: unknown, size: number, name: string) => {
  if (value === undefined || value === null) return null;
  if (!Number.isInteger(value) || (value as number) < 0) {
    return refuse(`${name} must be a position starting at 0.`);
  }
  return (value as number) < size
    ? (value as number)
    : refuse(`${name} points to nothing.`);
};

const readText = (value: unknown, name: string): string => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return refuse(`${name} must be text.`);
  return value.length <= MAX_TEXT_LENGTH
    ? value.trim()
    : refuse(`${name} can have at most ${MAX_TEXT_LENGTH} characters.`);
};

/** One answer for each question, in order. Open questions stay empty. */
const readAnswers = <T>(
  raw: CilsResponse,
  key: string,
  count: number,
  read: (value: unknown, name: string, position: number) => T,
): T[] => {
  const values: unknown = raw[key] ?? [];
  if (!Array.isArray(values) || values.length > count) {
    return refuse(`${key} must be a list with at most ${count} answers.`);
  }
  return Array.from({ length: count }, (_, position) =>
    read(values[position], `${key}[${position + 1}]`, position),
  );
};

const hasNoAnswers = (key: string) => (response: CilsResponse) =>
  listOf<unknown>(response, key).every(
    (answer) => answer === null || answer === '',
  );

/** {"choices": [0, 2, null]} */
const choices: CilsResponseType = {
  read: (raw, content) => {
    const questions = listOf<{ options: string[] }>(content, 'questions');
    return {
      choices: readAnswers(
        raw,
        'choices',
        questions.length,
        (value, name, position) =>
          readIndex(value, questions[position].options.length, name),
      ),
    };
  },
  isEmpty: hasNoAnswers('choices'),
};

const readTurns = (value: unknown): CilsSpeakingTurn[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_TURNS) {
    return refuse(`turns must be a list with at most ${MAX_TURNS} turns.`);
  }
  return (value as (Partial<CilsSpeakingTurn> | null)[]).map((turn) => {
    const { speaker, text } = turn ?? {};
    if (
      (speaker !== 'examiner' && speaker !== 'student') ||
      typeof text !== 'string' ||
      text.length > MAX_TURN_LENGTH
    ) {
      return refuse('Every turn needs a speaker and a short text.');
    }
    return { speaker, text: text.trim() };
  });
};

/**
 * The student picks one of two and talks:
 * {"roleIndex": 1, "turns": [{"speaker": "student", "text": "Buongiorno"}]}
 */
const talk = (part: CilsPart, options: string): CilsResponseType => {
  const key = CILS_CHOICE_KEYS[part];
  return {
    read: (raw, content) => ({
      [key]: readIndex(raw[key], listOf(content, options).length, key),
      turns: readTurns(raw.turns),
    }),
    isEmpty: (response) =>
      !listOf<CilsSpeakingTurn>(response, 'turns').some(
        (turn) => turn.speaker === 'student' && /\p{L}/u.test(turn.text),
      ),
  };
};

export const CILS_RESPONSE_TYPES: Record<
  CilsSkill,
  Record<CilsPart, CilsResponseType>
> = {
  [CilsSkill.LISTENING]: { 1: choices, 2: choices },
  [CilsSkill.READING]: {
    /** {"words": ["aiuta", ""]} */
    1: {
      read: (raw, content) => ({
        words: readAnswers(
          raw,
          'words',
          readBlanks(hideExample(content.passage as string)).length,
          readText,
        ),
      }),
      isEmpty: hasNoAnswers('words'),
    },
    /** Positions of the continuations: {"matches": [3, 0, null]} */
    2: {
      read: (raw, content) => {
        const options = listOf(content, 'continuations').length;
        return {
          matches: readAnswers(
            raw,
            'matches',
            listOf(content, 'texts').length,
            (value, name) => readIndex(value, options, name),
          ),
        };
      },
      isEmpty: hasNoAnswers('matches'),
    },
  },
  [CilsSkill.WRITING]: {
    /** {"imageIndex": 0, "text": "..."} */
    1: {
      read: (raw, content) => {
        const text = readText(raw.text, 'text');
        const imageIndex = readIndex(
          raw.imageIndex,
          listOf(content, 'images').length,
          'imageIndex',
        );
        return text && imageIndex === null
          ? refuse('imageIndex is required with a text.')
          : { imageIndex, text };
      },
      isEmpty: (response) => !response.text,
    },
    /** {"replies": ["...", "", "..."]} */
    2: {
      read: (raw, content) => ({
        replies: readAnswers(
          raw,
          'replies',
          listOf(content, 'messages').length,
          readText,
        ),
      }),
      isEmpty: hasNoAnswers('replies'),
    },
  },
  [CilsSkill.SPEAKING]: {
    1: talk(1, 'roles'),
    2: talk(2, 'topics'),
  },
};
