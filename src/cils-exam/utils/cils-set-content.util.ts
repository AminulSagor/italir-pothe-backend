import type { PlayLearnFields } from '../../play-learn/constants/play-learn-question-types.constant';
import { PlayLearnSkill } from '../../play-learn/types/play-learn.type';
import {
  parseQuestionContent,
  readMediaFiles,
} from '../../play-learn/utils/play-learn-question-content.util';
import type { CilsPartType } from '../constants/cils-part-types.constant';
import type { CilsSetContent } from '../types/cils-exam.type';
import { CilsMediaStatus } from '../types/cils-exam.type';

const needsFiles = (fields: PlayLearnFields): boolean =>
  Object.values(fields).some(
    (field) =>
      field.kind === 'file' ||
      (field.kind === 'list' && needsFiles(field.fields)),
  );

const MISSING_FILE = /FileId is required\.$/;

export interface ParsedCilsSet {
  content: CilsSetContent;
  itemCount: number;
  mediaStatus: CilsMediaStatus;
  /** Wrong shape or too long. Never stored, not even as a draft. */
  invalid: string[];
  /** To finish before the set can be published. Fine for a draft. */
  missing: string[];
  /** Audio and pictures that still have to be uploaded. */
  missingFiles: string[];
}

export const parseCilsSet = (
  type: CilsPartType,
  raw: unknown,
): ParsedCilsSet => {
  // The reader needs only the fields. It is shared with Play & Learn.
  const parsed = parseQuestionContent(
    {
      skill: PlayLearnSkill.READING,
      label: type.label,
      titleField: '',
      fields: type.fields,
    },
    raw,
  );
  const { content, invalid } = parsed;
  const missingFiles = parsed.missing.filter((line) => MISSING_FILE.test(line));
  const missing = parsed.missing.filter((line) => !MISSING_FILE.test(line));
  if (!invalid.length && !missing.length) {
    missing.push(...(type.check?.(content) ?? []));
  }

  const isUploaded =
    !missingFiles.length && readMediaFiles(type.fields, content).length > 0;
  return {
    content,
    itemCount: invalid.length ? 0 : type.countItems(content),
    mediaStatus: !needsFiles(type.fields)
      ? CilsMediaStatus.NONE
      : isUploaded
        ? CilsMediaStatus.UPLOADED
        : CilsMediaStatus.MISSING,
    invalid,
    missing,
    missingFiles,
  };
};
