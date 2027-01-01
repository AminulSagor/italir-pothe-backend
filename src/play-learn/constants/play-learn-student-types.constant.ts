import type {
  PlayLearnAnswerValue,
  PlayLearnOpenCheck,
  PlayLearnQuestionContent,
} from '../types/play-learn.type';
import {
  hideBlanks,
  normalizeText,
  normalizeTyped,
  readBlanks,
  shuffle,
  splitWords,
} from '../utils/play-learn-text.util';
import { items, str, strings } from './play-learn-question-types.constant';

export interface PlayLearnStudentType {
  /** What the student gets. It must never give the answer away. */
  view: (content: PlayLearnQuestionContent) => Record<string, unknown>;
  /**
   * The right answer, sent after the student has answered. Its keys are the
   * ones the app must send. Missing for spoken and free written answers.
   */
  solution?: (content: PlayLearnQuestionContent) => PlayLearnAnswerValue;
  /** Only for a typed answer. */
  acceptsText?: (content: PlayLearnQuestionContent, text: string) => boolean;
  /** How an answer without a solution is checked. */
  check?: (content: PlayLearnQuestionContent) => PlayLearnOpenCheck;
}

const pick = (content: Record<string, unknown>, ...keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, content[key]]));

const sameTyped = (first: string, second: string): boolean =>
  normalizeTyped(first) === normalizeTyped(second);

/** One right option. */
const choice = (...keys: string[]): PlayLearnStudentType => ({
  view: (content) => pick(content, ...keys),
  solution: (content) => ({ index: content.correctIndex as number }),
});

const clipTexts = (content: PlayLearnQuestionContent): string[] =>
  items(content, 'clips').map((clip) => clip.text as string);

/** The answer has one text for each clip, in the order of the clips. */
const clips: PlayLearnStudentType = {
  view: (content) => ({
    clips: items(content, 'clips').map((clip) => pick(clip, 'audioFileId')),
    texts: shuffle(clipTexts(content)),
  }),
  solution: (content) => ({ texts: clipTexts(content) }),
};

/** The answer has one word for each blank, in the order of the text. */
const blanks = (key: string, ...keys: string[]): PlayLearnStudentType => ({
  view: (content) => ({
    ...pick(content, ...keys),
    [key]: hideBlanks(str(content, key)),
    wordBank: shuffle([
      ...readBlanks(str(content, key)),
      ...strings(content, 'distractors'),
    ]),
  }),
  solution: (content) => ({ texts: readBlanks(str(content, key)) }),
});

/** The answer has the words of the sentence in the right order. */
const wordOrder = (...keys: string[]): PlayLearnStudentType => ({
  view: (content) => ({
    ...pick(content, ...keys),
    wordBank: shuffle([
      ...splitWords(str(content, 'sentence')),
      ...strings(content, 'distractors'),
    ]),
  }),
  solution: (content) => ({ texts: splitWords(str(content, 'sentence')) }),
});

/** Lowest match for Shadowing. The admin sets the one for Roleplay. */
const SHADOWING_MINIMUM_MATCH = 70;

/** Spoken, and judged by the AI with the hint of the admin. */
const spoken = (
  keys: string[],
  readGoals: (content: PlayLearnQuestionContent) => string[] = () => [],
): PlayLearnStudentType => ({
  view: (content) => pick(content, ...keys),
  check: (content) => ({
    kind: 'judge',
    task: pick(
      content,
      ...keys.filter((key) => !/FileId$|^mic|^avatar$/.test(key)),
    ),
    guide: str(content, 'aiHint'),
    goals: readGoals(content),
  }),
});

const correctIndexes = (content: PlayLearnQuestionContent, key: string) =>
  items(content, key).map((item) => item.correctIndex as number);

/** The student side of every key in PLAY_LEARN_QUESTION_TYPES. */
export const PLAY_LEARN_STUDENT_TYPES: Record<string, PlayLearnStudentType> = {
  // Listening
  transcription: {
    view: (content) => pick(content, 'audioFileId', 'instruction', 'accents'),
    solution: (content) => ({ text: str(content, 'transcript') }),
    acceptsText: (content, text) =>
      content.ignorePunctuation
        ? sameTyped(text, str(content, 'transcript'))
        : normalizeText(text) === normalizeText(str(content, 'transcript')),
  },
  'multiple-choice': choice(
    'audioFileId',
    'transcript',
    'question',
    'gloss',
    'options',
  ),
  'sentence-match': clips,
  'matching-pairs': clips,
  'speed-control': choice(
    'audioFileId',
    'transcript',
    'defaultSpeed',
    'question',
    'helper',
    'options',
  ),
  'sound-image': choice('audioFileId', 'scenes'),
  'fill-blanks': blanks('sentence', 'audioFileId', 'transcript', 'gloss'),

  // Reading
  'reading-runner': {
    ...choice(),
    view: (content) => ({
      ...pick(content, 'passage', 'question', 'options'),
      gloss: content.showGloss ? content.gloss : '',
    }),
  },
  'phrase-matching': {
    view: (content) => {
      const english = items(content, 'pairs').map((pair) => pair.english);
      return {
        instruction: content.instruction,
        italian: items(content, 'pairs').map((pair) => pair.italian),
        english: content.shuffle ? shuffle(english) : english,
      };
    },
    /** One English meaning for each Italian phrase, in that order. */
    solution: (content) => ({
      texts: items(content, 'pairs').map((pair) => pair.english as string),
    }),
  },
  'timed-synonyms': {
    view: (content) => ({
      ...pick(content, 'seconds', 'passage', 'showExpiredSummary'),
      words: items(content, 'words').map((word) => pick(word, 'options')),
    }),
    solution: (content) => ({ indexes: correctIndexes(content, 'words') }),
  },
  'sentence-jumble': {
    view: (content) => ({
      ...pick(content, 'scenario', 'instruction'),
      sentences: content.shuffle
        ? shuffle(strings(content, 'sentences'))
        : content.sentences,
    }),
    solution: (content) => ({ texts: strings(content, 'sentences') }),
  },
  'reading-hotspot': choice('clue', 'story', 'segments'),
  'cloze-deletion': blanks('passage', 'instruction'),
  'speed-ticker': {
    view: (content) => ({
      ...pick(content, 'seconds', 'passage', 'autoAdvance'),
      questions: items(content, 'questions').map((question) =>
        pick(question, 'question', 'options'),
      ),
    }),
    solution: (content) => ({ indexes: correctIndexes(content, 'questions') }),
  },

  // Writing
  'quick-reply': {
    view: (content) =>
      pick(
        content,
        'sender',
        'avatar',
        'headline',
        'message',
        'question',
        'phrases',
        'minWords',
        'maxWords',
      ),
    check: (content) => ({
      kind: 'judge',
      task: pick(content, 'sender', 'headline', 'message', 'question'),
      guide:
        'The text is a fitting reply to the message, and it says everything that "question" asks for.',
      goals: [],
      minWords: content.minWords as number,
      maxWords: content.maxWords as number,
    }),
  },
  dictation: wordOrder('audioFileId', 'headline', 'narrator', 'gloss'),
  'error-spotting': {
    view: (content) => ({
      ...pick(content, 'focus', 'meaning', 'headline'),
      words: splitWords(str(content, 'sentence')),
      choices: shuffle(strings(content, 'choices')),
    }),
    solution: (content) => ({
      index: content.wrongWordIndex as number,
      text: str(content, 'correction'),
    }),
    acceptsText: (content, text) => sameTyped(text, str(content, 'correction')),
  },
  reconstruction: wordOrder('meaning', 'headline'),
  'rapid-recall': {
    view: (content) =>
      pick(
        content,
        'seconds',
        'targetLength',
        'headline',
        'context',
        'prompt',
        'helpers',
      ),
    solution: (content) => ({ text: strings(content, 'accepted')[0] }),
    acceptsText: (content, text) =>
      strings(content, 'accepted').some((answer) => sameTyped(text, answer)),
  },
  'fill-blank': blanks('passage', 'headline', 'meaning'),
  'free-recall': {
    view: (content) =>
      pick(content, 'maxWords', 'starter', 'headline', 'prompt', 'criteria'),
    check: (content) => ({
      kind: 'judge',
      task: pick(content, 'headline', 'prompt'),
      guide: `The text does what "prompt" asks and covers every goal. One good answer, other wordings are fine: ${JSON.stringify(content.sampleAnswer)}`,
      goals: strings(content, 'criteria'),
      needsAllGoals: true,
      maxWords: content.maxWords as number,
    }),
  },

  // Speaking
  roleplay: {
    view: (content) =>
      pick(content, 'headline', 'scenario', 'cue', 'audioFileId', 'micHint'),
    check: (content) => ({
      kind: 'match',
      target: str(content, 'reference'),
      minimum: content.minimumMatch as number,
      required: strings(content, 'keyExpressions'),
    }),
  },
  shadowing: {
    view: (content) =>
      pick(
        content,
        'audioFileId',
        'defaultSpeed',
        'showSpeedToggle',
        'instruction',
        'phrase',
        'translation',
      ),
    check: (content) => ({
      kind: 'match',
      target: str(content, 'phrase'),
      minimum: SHADOWING_MINIMUM_MATCH,
      required: [],
    }),
  },
  storytelling: spoken(
    ['imageFileId', 'altText', 'headline', 'instruction', 'cues'],
    (content) => strings(content, 'cues'),
  ),
  'sentence-building': {
    ...spoken(['words', 'headline'], (content) =>
      items(content, 'words').map((word) => word.italian as string),
    ),
    view: (content) => ({
      ...pick(content, 'words', 'headline'),
      example: content.showExample ? content.example : '',
    }),
  },
  'fluency-run': spoken(
    ['topic', 'checkpoints', 'micLabel', 'micHint', 'helper'],
    (content) => strings(content, 'checkpoints'),
  ),
  'low-pressure-roleplay': spoken([
    'partner',
    'avatar',
    'audioFileId',
    'line',
    'cue',
  ]),
  'situational-qa': spoken([
    'speaker',
    'question',
    'translation',
    'ideas',
    'micHint',
  ]),
};
