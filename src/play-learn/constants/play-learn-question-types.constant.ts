import type { PlayLearnQuestionContent } from '../types/play-learn.type';
import { PlayLearnSkill } from '../types/play-learn.type';
import {
  hasBrokenBlanks,
  hasDuplicates,
  readBlanks,
  splitWords,
} from '../utils/play-learn-text.util';

export type PlayLearnField =
  | { kind: 'text'; max: number; optional?: boolean }
  | {
      kind: 'number';
      values?: number[];
      min: number;
      max: number;
      default: number;
    }
  | { kind: 'flag'; default: boolean }
  | { kind: 'file'; media: 'audio' | 'image'; optional?: boolean }
  /** Position in another field: a list, or the words of a sentence. */
  | { kind: 'index'; of: string }
  | { kind: 'texts'; min: number; max: number; length: number }
  | { kind: 'list'; min: number; max: number; fields: PlayLearnFields };

export type PlayLearnFields = Record<string, PlayLearnField>;

export interface PlayLearnQuestionType {
  skill: PlayLearnSkill;
  label: string;
  /** Field shown as the question title in admin lists. */
  titleField: string;
  fields: PlayLearnFields;
  /** Rules between fields. Runs only when nothing is missing. */
  check?: (content: PlayLearnQuestionContent) => string[];
}

const text = (max = 300): PlayLearnField => ({ kind: 'text', max });
const optionalText = (max = 300): PlayLearnField => ({
  kind: 'text',
  max,
  optional: true,
});
const texts = (min: number, max: number, length = 300): PlayLearnField => ({
  kind: 'texts',
  min,
  max,
  length,
});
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
const oneOf = (values: number[], defaultValue: number): PlayLearnField => ({
  kind: 'number',
  values,
  min: Math.min(...values),
  max: Math.max(...values),
  default: defaultValue,
});
const flag = (defaultValue = true): PlayLearnField => ({
  kind: 'flag',
  default: defaultValue,
});
const index = (of: string): PlayLearnField => ({ kind: 'index', of });
const audio: PlayLearnField = { kind: 'file', media: 'audio' };
const image: PlayLearnField = { kind: 'file', media: 'image' };
/** What the AI must look for in an open spoken answer. */
const aiHint = text(1500);

export const str = (content: PlayLearnQuestionContent, key: string) =>
  content[key] as string;
export const strings = (content: PlayLearnQuestionContent, key: string) =>
  content[key] as string[];
export const items = (content: PlayLearnQuestionContent, key: string) =>
  content[key] as Record<string, unknown>[];

const distinct = (values: string[], name: string): string[] =>
  hasDuplicates(values) ? [`${name} must all be different.`] : [];

const checkBlanks = (
  content: PlayLearnQuestionContent,
  key: string,
  max: number,
): string[] => {
  const value = str(content, key);
  const blanks = readBlanks(value);
  if (hasBrokenBlanks(value)) {
    return ['Every [blank] needs a word between two brackets.'];
  }
  if (blanks.length < 1 || blanks.length > max) {
    return [
      max === 1
        ? 'Put exactly one word in [brackets].'
        : `Put 1 to ${max} words in [brackets].`,
    ];
  }
  const answers = new Set(blanks.map((word) => word.toLowerCase()));
  return strings(content, 'distractors').some((word) =>
    answers.has(word.toLowerCase()),
  )
    ? ['A wrong word cannot be the same as a correct word.']
    : distinct(strings(content, 'distractors'), 'Wrong words');
};

const checkSentence = (content: PlayLearnQuestionContent): string[] =>
  splitWords(str(content, 'sentence')).length < 2
    ? ['The sentence needs at least two words.']
    : [];

const checkOptions = (content: PlayLearnQuestionContent): string[] =>
  distinct(strings(content, 'options'), 'Answer options');

const checkClips = (content: PlayLearnQuestionContent): string[] =>
  distinct(
    items(content, 'clips').map((clip) => clip.text as string),
    'Clip texts',
  );

/**
 * The 28 question types. The keys match the type ids of the admin panel, and
 * the field names are the API contract for its forms.
 */
export const PLAY_LEARN_QUESTION_TYPES: Record<string, PlayLearnQuestionType> =
  {
    // Listening
    transcription: {
      skill: PlayLearnSkill.LISTENING,
      label: 'Transcription',
      titleField: 'transcript',
      fields: {
        audioFileId: audio,
        instruction: text(),
        transcript: text(500),
        /** Letters such as "è" offered above the keyboard. */
        accents: texts(0, 12, 4),
        ignorePunctuation: flag(),
      },
    },
    'multiple-choice': {
      skill: PlayLearnSkill.LISTENING,
      label: 'Multiple Choice',
      titleField: 'question',
      fields: {
        audioFileId: audio,
        transcript: optionalText(1500),
        question: text(),
        gloss: optionalText(),
        options: texts(2, 6),
        correctIndex: index('options'),
      },
      check: checkOptions,
    },
    'sentence-match': {
      skill: PlayLearnSkill.LISTENING,
      label: 'Sentence Match',
      titleField: 'clips.text',
      fields: { clips: list(3, 3, { audioFileId: audio, text: text() }) },
      check: checkClips,
    },
    'matching-pairs': {
      skill: PlayLearnSkill.LISTENING,
      label: 'Matching Pairs',
      titleField: 'clips.text',
      fields: { clips: list(4, 4, { audioFileId: audio, text: text(120) }) },
      check: checkClips,
    },
    'speed-control': {
      skill: PlayLearnSkill.LISTENING,
      label: 'Speed Control',
      titleField: 'question',
      fields: {
        audioFileId: audio,
        transcript: optionalText(1500),
        defaultSpeed: oneOf([0.5, 1], 0.5),
        question: text(),
        helper: optionalText(),
        options: texts(3, 3),
        correctIndex: index('options'),
      },
      check: checkOptions,
    },
    'sound-image': {
      skill: PlayLearnSkill.LISTENING,
      label: 'Sound-Image',
      titleField: 'scenes.label',
      fields: {
        audioFileId: audio,
        scenes: list(4, 4, {
          imageFileId: image,
          label: text(80),
          translation: text(80),
        }),
        correctIndex: index('scenes'),
      },
      check: (content) =>
        distinct(
          items(content, 'scenes').map((scene) => scene.label as string),
          'Scene labels',
        ),
    },
    'fill-blanks': {
      skill: PlayLearnSkill.LISTENING,
      label: 'Fill-in-the-Blanks',
      titleField: 'sentence',
      fields: {
        audioFileId: audio,
        transcript: optionalText(1500),
        sentence: text(500),
        gloss: optionalText(500),
        distractors: texts(1, 7, 60),
      },
      check: (content) => checkBlanks(content, 'sentence', 1),
    },

    // Reading
    'reading-runner': {
      skill: PlayLearnSkill.READING,
      label: 'Reading Runner',
      titleField: 'question',
      fields: {
        passage: text(2000),
        gloss: optionalText(2000),
        showGloss: flag(),
        question: text(),
        options: texts(3, 3),
        correctIndex: index('options'),
      },
      check: checkOptions,
    },
    'phrase-matching': {
      skill: PlayLearnSkill.READING,
      label: 'Phrase Matching',
      titleField: 'pairs.italian',
      fields: {
        instruction: text(),
        shuffle: flag(),
        pairs: list(4, 4, { italian: text(120), english: text(120) }),
      },
      check: (content) => [
        ...distinct(
          items(content, 'pairs').map((pair) => pair.italian as string),
          'Italian phrases',
        ),
        ...distinct(
          items(content, 'pairs').map((pair) => pair.english as string),
          'English meanings',
        ),
      ],
    },
    'timed-synonyms': {
      skill: PlayLearnSkill.READING,
      label: 'Timed Synonyms',
      titleField: 'passage',
      fields: {
        seconds: number(5, 300, 18),
        passage: text(1000),
        showExpiredSummary: flag(),
        /** One entry for each [highlighted] word, in the same order. */
        words: list(1, 8, {
          options: texts(4, 4, 80),
          correctIndex: index('options'),
        }),
      },
      check: (content) => {
        const passage = str(content, 'passage');
        const words = items(content, 'words');
        if (
          hasBrokenBlanks(passage) ||
          readBlanks(passage).length !== words.length
        ) {
          return ['Every [highlighted] word needs its own synonym options.'];
        }
        return words.flatMap(checkOptions);
      },
    },
    'sentence-jumble': {
      skill: PlayLearnSkill.READING,
      label: 'Sentence Jumble',
      titleField: 'scenario',
      fields: {
        scenario: text(160),
        instruction: text(),
        shuffle: flag(),
        /** In the correct order. */
        sentences: texts(3, 8),
      },
      check: (content) => distinct(strings(content, 'sentences'), 'Sentences'),
    },
    'reading-hotspot': {
      skill: PlayLearnSkill.READING,
      label: 'Reading Hotspot',
      titleField: 'clue',
      fields: {
        clue: text(),
        story: text(2000),
        segments: texts(4, 4, 500),
        correctIndex: index('segments'),
      },
      check: (content) => distinct(strings(content, 'segments'), 'Zones'),
    },
    'cloze-deletion': {
      skill: PlayLearnSkill.READING,
      label: 'Cloze Deletion',
      titleField: 'passage',
      fields: {
        instruction: text(),
        passage: text(2000),
        distractors: texts(1, 10, 60),
      },
      check: (content) => checkBlanks(content, 'passage', 8),
    },
    'speed-ticker': {
      skill: PlayLearnSkill.READING,
      label: 'Speed Ticker',
      titleField: 'passage',
      fields: {
        seconds: number(5, 300, 15),
        /** Key phrases are marked with **bold**. */
        passage: text(2000),
        autoAdvance: flag(),
        questions: list(2, 2, {
          question: text(),
          options: texts(3, 3),
          correctIndex: index('options'),
        }),
      },
      check: (content) => items(content, 'questions').flatMap(checkOptions),
    },

    // Writing
    'quick-reply': {
      skill: PlayLearnSkill.WRITING,
      label: 'Quick Reply',
      titleField: 'message',
      fields: {
        sender: text(80),
        /** Name of the picture preset shown beside the message. */
        avatar: optionalText(60),
        headline: text(160),
        message: text(1000),
        /** What the reply must say. The AI judges the reply with it. */
        question: text(500),
        phrases: texts(1, 8, 120),
        minWords: number(1, 200, 15),
        maxWords: number(1, 300, 35),
      },
      check: (content) =>
        (content.minWords as number) > (content.maxWords as number)
          ? ['Minimum words cannot be more than maximum words.']
          : [],
    },
    dictation: {
      skill: PlayLearnSkill.WRITING,
      label: 'Dictation',
      titleField: 'sentence',
      fields: {
        audioFileId: audio,
        headline: text(160),
        narrator: text(80),
        sentence: text(500),
        gloss: optionalText(500),
        distractors: texts(0, 10, 60),
      },
      check: checkSentence,
    },
    'error-spotting': {
      skill: PlayLearnSkill.WRITING,
      label: 'Error Spotting',
      titleField: 'sentence',
      fields: {
        focus: text(120),
        meaning: text(),
        headline: text(160),
        sentence: text(500),
        wrongWordIndex: index('sentence'),
        correction: text(60),
        choices: texts(2, 5, 60),
      },
      check: (content) => {
        const wrong = splitWords(str(content, 'sentence'))[
          content.wrongWordIndex as number
        ];
        const correction = str(content, 'correction').toLowerCase();
        const choices = strings(content, 'choices');
        return [
          ...checkSentence(content),
          ...(wrong.toLowerCase() === correction
            ? ['The correction must differ from the wrong word.']
            : []),
          ...(choices.some((choice) => choice.toLowerCase() === correction)
            ? []
            : ['The choices must include the correction.']),
          ...distinct(choices, 'Choices'),
        ];
      },
    },
    reconstruction: {
      skill: PlayLearnSkill.WRITING,
      label: 'Reconstruction',
      titleField: 'sentence',
      fields: {
        meaning: text(),
        headline: text(160),
        sentence: text(500),
        distractors: texts(0, 6, 60),
      },
      check: checkSentence,
    },
    'rapid-recall': {
      skill: PlayLearnSkill.WRITING,
      label: 'Rapid Recall',
      titleField: 'prompt',
      fields: {
        seconds: number(5, 120, 15),
        targetLength: optionalText(40),
        headline: text(160),
        context: text(80),
        /** English text the student translates. */
        prompt: text(),
        /** Every Italian answer that counts as correct. */
        accepted: texts(1, 10, 200),
        helpers: texts(0, 6, 60),
      },
    },
    'fill-blank': {
      skill: PlayLearnSkill.WRITING,
      label: 'Fill-in-the-Blank',
      titleField: 'passage',
      fields: {
        headline: text(160),
        passage: text(1000),
        meaning: optionalText(1000),
        distractors: texts(1, 10, 60),
      },
      check: (content) => checkBlanks(content, 'passage', 6),
    },
    'free-recall': {
      skill: PlayLearnSkill.WRITING,
      label: 'Free Recall',
      titleField: 'prompt',
      fields: {
        maxWords: number(5, 300, 25),
        starter: optionalText(160),
        headline: text(160),
        prompt: text(1000),
        /** Points the message must cover, shown to the student. */
        criteria: texts(1, 5, 120),
        sampleAnswer: text(1000),
      },
    },

    // Speaking
    roleplay: {
      skill: PlayLearnSkill.SPEAKING,
      label: 'Roleplay',
      titleField: 'headline',
      fields: {
        headline: text(160),
        scenario: text(500),
        cue: text(),
        audioFileId: { kind: 'file', media: 'audio', optional: true },
        reference: text(500),
        keyExpressions: texts(1, 8, 120),
        minimumMatch: number(50, 100, 85),
        micHint: optionalText(120),
      },
    },
    shadowing: {
      skill: PlayLearnSkill.SPEAKING,
      label: 'Shadowing',
      titleField: 'phrase',
      fields: {
        audioFileId: audio,
        defaultSpeed: oneOf([0.8, 1], 0.8),
        showSpeedToggle: flag(),
        instruction: text(160),
        phrase: text(500),
        translation: text(500),
      },
    },
    storytelling: {
      skill: PlayLearnSkill.SPEAKING,
      label: 'Storytelling',
      titleField: 'headline',
      fields: {
        imageFileId: image,
        altText: text(),
        headline: text(160),
        instruction: text(500),
        cues: texts(0, 3, 80),
        aiHint,
      },
    },
    'sentence-building': {
      skill: PlayLearnSkill.SPEAKING,
      label: 'Sentence Building',
      titleField: 'words.italian',
      fields: {
        words: list(3, 3, { italian: text(60), english: text(60) }),
        headline: text(160),
        example: optionalText(500),
        showExample: flag(),
        aiHint,
      },
      check: (content) =>
        distinct(
          items(content, 'words').map((word) => word.italian as string),
          'Target words',
        ),
    },
    'fluency-run': {
      skill: PlayLearnSkill.SPEAKING,
      label: 'Fluency Run-through',
      titleField: 'topic',
      fields: {
        topic: text(),
        checkpoints: texts(3, 3, 120),
        micLabel: optionalText(80),
        micHint: optionalText(120),
        helper: optionalText(500),
        aiHint,
      },
    },
    'low-pressure-roleplay': {
      skill: PlayLearnSkill.SPEAKING,
      label: 'Low-Pressure Roleplay',
      titleField: 'line',
      fields: {
        partner: text(80),
        avatar: optionalText(2),
        audioFileId: audio,
        line: text(),
        cue: text(),
        aiHint,
      },
    },
    'situational-qa': {
      skill: PlayLearnSkill.SPEAKING,
      label: 'Situational Q&A',
      titleField: 'question',
      fields: {
        speaker: text(80),
        question: text(),
        translation: text(),
        ideas: texts(0, 2, 160),
        micHint: optionalText(120),
        aiHint,
      },
    },
  };

export const PLAY_LEARN_QUESTION_TYPE_IDS = Object.keys(
  PLAY_LEARN_QUESTION_TYPES,
);
