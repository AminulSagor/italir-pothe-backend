import type { CilsSetContent } from '../types/cils-exam.type';
import { CILS_SKILL_ORDER, CilsSkill } from '../types/cils-exam.type';

const MINUTE = 60;

const MODULE_SECONDS = {
  [CilsSkill.LISTENING]: 20 * MINUTE,
  [CilsSkill.READING]: 30 * MINUTE,
  [CilsSkill.WRITING]: 40 * MINUTE,
};

/** The pause before each module. */
const BREAK_SECONDS: Record<CilsSkill, number> = {
  [CilsSkill.LISTENING]: 0,
  [CilsSkill.READING]: 10,
  [CilsSkill.WRITING]: 15 * MINUTE,
  [CilsSkill.SPEAKING]: 2 * MINUTE,
};

/** Only these breaks have a skip button. A module can never be skipped. */
export const SKIPPABLE_BREAKS: readonly CilsSkill[] = [
  CilsSkill.WRITING,
  CilsSkill.SPEAKING,
];

/** The roleplay takes 2 to 3 minutes. */
export const ROLEPLAY_SECONDS = 3 * MINUTE;
/** To pick the situation and, later, the topic. */
const CHOICE_SECONDS = MINUTE;
/** After the last module, answers kept on the phone can still arrive. */
const LATE_ANSWER_SECONDS = 5 * MINUTE;

export interface CilsTimeline {
  currentSkill: CilsSkill;
  startsAt: Date;
  endsAt: Date;
  speakingSeconds: number;
}

const addSeconds = (date: Date, seconds: number): Date =>
  new Date(date.getTime() + seconds * 1000);

export const getSpeakingSeconds = (monologue: CilsSetContent): number =>
  CHOICE_SECONDS +
  ROLEPLAY_SECONDS +
  CHOICE_SECONDS +
  (monologue.prepSeconds as number) +
  (monologue.speakingSeconds as number);

export const startModule = (
  skill: CilsSkill,
  startsAt: Date,
  speakingSeconds: number,
): CilsTimeline => ({
  currentSkill: skill,
  startsAt,
  endsAt: addSeconds(
    startsAt,
    skill === CilsSkill.SPEAKING ? speakingSeconds : MODULE_SECONDS[skill],
  ),
  speakingSeconds,
});

/** The module after this one with its break, or null after the last one. */
export const getNextModule = (
  timeline: CilsTimeline,
  endedAt: Date,
): CilsTimeline | null => {
  const next = CILS_SKILL_ORDER.at(
    CILS_SKILL_ORDER.indexOf(timeline.currentSkill) + 1,
  );
  return next
    ? startModule(
        next,
        addSeconds(endedAt, BREAK_SECONDS[next]),
        timeline.speakingSeconds,
      )
    : null;
};

/**
 * Where the exam is now. The clock never waits for the student, so several
 * modules can have passed since the last time. Null when the exam is over.
 */
export const moveTimeline = (
  timeline: CilsTimeline,
  now: Date,
): CilsTimeline | null => {
  let current = timeline;
  while (current.endsAt <= now) {
    const next = getNextModule(current, current.endsAt);
    if (!next) {
      return addSeconds(current.endsAt, LATE_ANSWER_SECONDS) <= now
        ? null
        : current;
    }
    current = next;
  }
  return current;
};
