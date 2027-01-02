import type { CilsExamPart } from '../entities/cils-exam-part.entity';
import type { CilsPart, CilsSpeakingTurn } from '../types/cils-exam.type';
import { CilsSkill } from '../types/cils-exam.type';
import { CILS_CHOICE_KEYS, CILS_RESPONSE_TYPES } from './cils-response.util';
import { ROLEPLAY_SECONDS } from './cils-timeline.util';

const OPTION_LISTS: Record<CilsPart, string> = { 1: 'roles', 2: 'topics' };

/** The situation or topic the student picked. */
export const readChosenOption = ({
  part,
  content,
  response,
}: CilsExamPart): Record<string, string> | null => {
  const index = response?.[CILS_CHOICE_KEYS[part]] as number | null | undefined;
  const options = content[OPTION_LISTS[part]] as Record<string, string>[];
  return options[index ?? -1] ?? null;
};

export const readTurns = ({ response }: CilsExamPart): CilsSpeakingTurn[] =>
  (response?.turns as CilsSpeakingTurn[] | undefined) ?? [];

export const getTalkSeconds = ({ part, content }: CilsExamPart): number =>
  part === 1 ? ROLEPLAY_SECONDS : (content.speakingSeconds as number);

/** True when nothing was heard: no words and no recording. */
export const isSilent = ({
  part,
  response,
  recordingFileId,
}: CilsExamPart): boolean =>
  !recordingFileId &&
  (!response ||
    CILS_RESPONSE_TYPES[CilsSkill.SPEAKING][part].isEmpty(response));

/** The AI examiner never opened, so the student could not take this part. */
export const isMissedByExaminer = (part: CilsExamPart): boolean =>
  part.examinerFailed && !part.voiceSessions;

/** The student talked, but the phone has not sent the recording yet. */
export const isWaitingForRecording = (part: CilsExamPart): boolean =>
  part.skill === CilsSkill.SPEAKING &&
  part.voiceSessions > 0 &&
  !part.recordingFileId;
