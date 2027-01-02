import type {
  PlayLearnField,
  PlayLearnFields,
} from '../../play-learn/constants/play-learn-question-types.constant';
import {
  hasBrokenBlanks,
  hasDuplicates,
  readBlanks,
} from '../../play-learn/utils/play-learn-text.util';
import type { CilsPart, CilsSetContent } from '../types/cils-exam.type';
import { CilsSkill } from '../types/cils-exam.type';
import {
  hasBrokenExample,
  hideExample,
  readExample,
} from '../utils/cils-cloze.util';

export interface CilsPartType {
  /** Shown as the question type in admin lists. */
  label: string;
  fields: PlayLearnFields;
  countItems: (content: CilsSetContent) => number;
  /** Rules between fields. Runs only when no text is missing. */
  check?: (content: CilsSetContent) => string[];
}

const MAX_QUESTIONS = 20;
const CLOCK = /^\d{1,2}:[0-5]\d$/;

const text = (max = 300): PlayLearnField => ({ kind: 'text', max });
const list = (
  min: number,
  max: number,
  fields: PlayLearnFields,
): PlayLearnField => ({ kind: 'list', min, max, fields });
const number = (
  min: number,
  max: number,
  defaultValue: number,
): PlayLearnField => ({ kind: 'number', min, max, default: defaultValue });

const str = (content: CilsSetContent, key: string) => content[key] as string;
const items = (content: CilsSetContent, key: string) =>
  content[key] as Record<string, unknown>[];
const countOf = (key: string) => (content: CilsSetContent) =>
  items(content, key).length;

const toSeconds = (clock: string): number => {
  const [minutes, seconds] = clock.split(':').map(Number);
  return minutes * 60 + seconds;
};

const checkQuestions = (content: CilsSetContent): string[] =>
  items(content, 'questions').flatMap((question, position) => {
    const name = `Question ${position + 1}`;
    const start = question.start as string;
    const end = question.end as string;
    const problems: string[] = [];
    if (!CLOCK.test(start) || !CLOCK.test(end)) {
      problems.push(`${name}: write the times like 01:25.`);
    } else if (toSeconds(start) >= toSeconds(end)) {
      problems.push(`${name}: the end must be after the start.`);
    }
    if (hasDuplicates(question.options as string[])) {
      problems.push(`${name}: the options must all be different.`);
    }
    return problems;
  });

/** One audio for the whole part, heard only once. */
const listeningPart = (label: string, optionCount: number): CilsPartType => ({
  label,
  fields: {
    audioFileId: { kind: 'file', media: 'audio' },
    questions: list(1, MAX_QUESTIONS, {
      /** Where the question is in the audio, such as "01:25". */
      start: text(5),
      end: text(5),
      question: text(500),
      options: {
        kind: 'texts',
        min: optionCount,
        max: optionCount,
        length: 300,
      },
      correctIndex: { kind: 'index', of: 'options' },
    }),
  },
  countItems: countOf('questions'),
  check: checkQuestions,
});

const checkCloze = (content: CilsSetContent): string[] => {
  const passage = str(content, 'passage');
  if (hasBrokenExample(passage) || hasBrokenBlanks(hideExample(passage))) {
    return [
      'Put every answer in [brackets] and at most one example in {braces}.',
    ];
  }
  const answers = readBlanks(passage);
  if (!answers.length || answers.length > MAX_QUESTIONS) {
    return [`Put 1 to ${MAX_QUESTIONS} answers in [brackets].`];
  }
  // All of them are in one word bank, so every word must have one place.
  const example = readExample(passage);
  const wordBank = [
    ...(example ? [example] : []),
    ...answers,
    ...(content.distractors as string[]),
  ];
  return hasDuplicates(wordBank)
    ? ['The example, the answers and the extra words must all be different.']
    : [];
};

const checkMatching = (content: CilsSetContent): string[] => {
  const continuations = content.continuations as string[];
  const keys = items(content, 'texts').map((item) => item.key as string);
  const problems: string[] = [];
  keys.forEach((key, position) => {
    const index = key.charCodeAt(0) - 65;
    if (index < 0 || index >= continuations.length) {
      problems.push(`Text ${position + 1}: there is no continuation ${key}.`);
    }
  });
  if (hasDuplicates(keys)) {
    problems.push('Two texts cannot have the same continuation.');
  }
  if (hasDuplicates(continuations)) {
    problems.push('The continuations must all be different.');
  }
  return problems;
};

const checkWordLimits = (content: CilsSetContent): string[] =>
  (content.minWords as number) > (content.maxWords as number)
    ? ['The minimum word count is higher than the maximum.']
    : [];

/**
 * The form of each part of the exam. The field names are the API contract for
 * the admin panel.
 */
export const CILS_PART_TYPES: Record<
  CilsSkill,
  Record<CilsPart, CilsPartType>
> = {
  [CilsSkill.LISTENING]: {
    1: listeningPart('Dialogue', 3),
    2: listeningPart('Announcement', 2),
  },
  [CilsSkill.READING]: {
    1: {
      label: 'Cloze Passage',
      fields: {
        passageTitle: text(200),
        /** "Un ufficio {pubblico} che [aiuta] le persone." */
        passage: text(6000),
        distractors: { kind: 'texts', min: 0, max: 12, length: 60 },
      },
      countItems: (content) => readBlanks(str(content, 'passage')).length,
      check: checkCloze,
    },
    2: {
      label: 'Text Matching',
      fields: {
        /** In the order A, B, C. Those without a text are distractors. */
        continuations: { kind: 'texts', min: 2, max: 26, length: 300 },
        texts: list(1, MAX_QUESTIONS, {
          prompt: text(500),
          /** Capital letter of the right continuation. */
          key: text(1),
        }),
      },
      countItems: countOf('texts'),
      check: checkMatching,
    },
  },
  [CilsSkill.WRITING]: {
    1: {
      label: 'Image Description',
      fields: {
        taskTitle: text(200),
        instructions: text(1000),
        minWords: number(1, 500, 40),
        maxWords: number(1, 500, 60),
        /** The student writes about one of them. */
        images: list(2, 2, {
          imageFileId: { kind: 'file', media: 'image' },
          modelAnswer: text(2000),
          gradingCriteria: text(3000),
        }),
      },
      countItems: countOf('images'),
      check: checkWordLimits,
    },
    2: {
      label: 'Short Messages',
      fields: {
        /** For each reply. */
        minWords: number(1, 500, 15),
        maxWords: number(1, 500, 30),
        gradingCriteria: text(3000),
        messages: list(1, 3, {
          title: { kind: 'text', max: 120, optional: true },
          prompt: text(1000),
          modelAnswer: text(1000),
        }),
      },
      countItems: countOf('messages'),
      check: checkWordLimits,
    },
  },
  [CilsSkill.SPEAKING]: {
    1: {
      label: 'Roleplay Dialogue',
      fields: {
        /** Role A and Role B. The student picks one. */
        roles: list(2, 2, {
          scenarioTitle: text(200),
          roleTitle: text(200),
          /** Shown to the student and used by the AI to give marks. */
          prompt: text(2000),
        }),
      },
      countItems: countOf('roles'),
    },
    2: {
      label: 'Solo Monologue',
      fields: {
        instructions: text(500),
        speakingSeconds: number(30, 300, 90),
        prepSeconds: number(0, 300, 30),
        /** The student picks one. */
        topics: list(2, 2, { title: text(200), prompt: text(2000) }),
      },
      countItems: countOf('topics'),
    },
  },
};
