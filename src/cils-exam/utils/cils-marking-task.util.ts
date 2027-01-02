import { splitWords } from '../../play-learn/utils/play-learn-text.util';
import {
  buildSpeakingRules,
  type CilsMarkingTask,
  WORD_LIMIT_RULE,
} from '../constants/cils-marking-prompts.constant';
import type { CilsExamPart } from '../entities/cils-exam-part.entity';
import { CilsSkill } from '../types/cils-exam.type';
import { readChosenOption, readTurns } from './cils-speaking.util';

interface CilsPicture {
  modelAnswer: string;
  gradingCriteria: string;
}

const withWordCount = (text: string) => ({
  text,
  words: splitWords(text).length,
});

const describePicture = ({
  content,
  response,
}: CilsExamPart): CilsMarkingTask => {
  const { imageIndex, text } = response as { imageIndex: number; text: string };
  const { modelAnswer, gradingCriteria } = (content.images as CilsPicture[])[
    imageIndex
  ];
  return {
    task: 'Describe the chosen picture in writing. The model answer and the criteria say what the picture shows.',
    rules: [WORD_LIMIT_RULE],
    material: {
      title: content.taskTitle,
      instructions: content.instructions,
      minWords: content.minWords,
      maxWords: content.maxWords,
      gradingCriteria,
      modelAnswer,
    },
    answer: withWordCount(text),
  };
};

const answerMessages = ({
  content,
  response,
}: CilsExamPart): CilsMarkingTask => ({
  task: 'Write a short reply to every message.',
  rules: [
    WORD_LIMIT_RULE,
    'Every reply is worth the same share of the mark. An empty reply gets nothing for its share. The word limits are for each reply.',
  ],
  material: {
    minWords: content.minWords,
    maxWords: content.maxWords,
    gradingCriteria: content.gradingCriteria,
    messages: content.messages,
  },
  answer: (response?.replies as string[]).map(withWordCount),
});

const talk = (part: CilsExamPart): CilsMarkingTask => ({
  task:
    part.part === 1
      ? 'Talk with the examiner in a roleplay of 2 to 3 minutes. The prompt of the situation is also the grading criteria.'
      : `Speak alone about the topic for about ${String(part.content.speakingSeconds)} seconds. The prompt of the topic is also the grading criteria. A short question of the examiner after a stop is normal help.`,
  rules: buildSpeakingRules(part.recordingFileId !== null),
  material: readChosenOption(part),
  answer: readTurns(part),
});

/** What the AI needs to mark a writing or speaking part. */
export const getMarkingTask = (part: CilsExamPart): CilsMarkingTask => {
  if (part.skill === CilsSkill.SPEAKING) return talk(part);
  return part.part === 1 ? describePicture(part) : answerMessages(part);
};
