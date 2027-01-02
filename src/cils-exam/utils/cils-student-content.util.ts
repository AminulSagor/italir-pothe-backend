import {
  hideBlanks,
  readBlanks,
} from '../../play-learn/utils/play-learn-text.util';
import type { CilsPart, CilsSetContent } from '../types/cils-exam.type';
import { CilsSkill } from '../types/cils-exam.type';
import { hideExample } from './cils-cloze.util';

export interface CilsFileLink {
  fileId: string;
  url: string;
  durationSeconds: number | null;
}

type StudentContent = (
  content: CilsSetContent,
  findLink: (fileId: unknown) => Omit<CilsFileLink, 'fileId'> | null,
) => Record<string, unknown>;

/** Copies only the named fields, so a new admin field never leaks. */
const only = (source: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, source[key]]));

const each = (content: CilsSetContent, key: string, keys: string[]) =>
  (content[key] as Record<string, unknown>[]).map((item) => only(item, keys));

const listening: StudentContent = (content, findLink) => ({
  audio: findLink(content.audioFileId),
  questions: each(content, 'questions', [
    'start',
    'end',
    'question',
    'options',
  ]),
});

/** What the student sees of each part. No answers and no grading criteria. */
export const CILS_STUDENT_CONTENT: Record<
  CilsSkill,
  Record<CilsPart, StudentContent>
> = {
  [CilsSkill.LISTENING]: { 1: listening, 2: listening },
  [CilsSkill.READING]: {
    1: (content) => {
      const passage = content.passage as string;
      return {
        passageTitle: content.passageTitle,
        /** "Un ufficio {pubblico} che [] le persone." */
        passage: hideBlanks(passage),
        // In ABC order, which says nothing about the right places.
        wordBank: [
          ...readBlanks(hideExample(passage)),
          ...(content.distractors as string[]),
        ].sort((a, b) => a.localeCompare(b, 'it')),
      };
    },
    2: (content) => ({
      continuations: content.continuations,
      texts: each(content, 'texts', ['prompt']),
    }),
  },
  [CilsSkill.WRITING]: {
    1: (content, findLink) => ({
      ...only(content, ['taskTitle', 'instructions', 'minWords', 'maxWords']),
      images: (content.images as { imageFileId: string }[]).map((image) => ({
        url: findLink(image.imageFileId)?.url ?? null,
      })),
    }),
    2: (content) => ({
      ...only(content, ['minWords', 'maxWords']),
      messages: each(content, 'messages', ['title', 'prompt']),
    }),
  },
  [CilsSkill.SPEAKING]: {
    1: (content) => ({
      roles: each(content, 'roles', ['scenarioTitle', 'roleTitle', 'prompt']),
    }),
    2: (content) => ({
      ...only(content, ['instructions', 'speakingSeconds', 'prepSeconds']),
      topics: each(content, 'topics', ['title', 'prompt']),
    }),
  },
};
