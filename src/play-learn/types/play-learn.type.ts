export enum PlayLearnSkill {
  READING = 'reading',
  LISTENING = 'listening',
  SPEAKING = 'speaking',
  WRITING = 'writing',
}

/** Order in which a student opens the skills of a milestone. */
export const PLAY_LEARN_SKILL_ORDER = [
  PlayLearnSkill.READING,
  PlayLearnSkill.LISTENING,
  PlayLearnSkill.SPEAKING,
  PlayLearnSkill.WRITING,
] as const;

/** Regions and milestones are never deleted, only hidden as a draft. */
export enum PlayLearnVisibility {
  DRAFT = 'draft',
  LIVE = 'live',
}

export enum PlayLearnQuestionStatus {
  DRAFT = 'draft',
  ACTIVE = 'active',
}

export enum PlayLearnMediaStatus {
  /** This kind of question has no audio or picture. */
  NONE = 'none',
  MISSING = 'missing',
  UPLOADED = 'uploaded',
}

export type PlayLearnQuestionContent = Record<string, unknown>;

/** XP for a correct answer. There are no other Play & Learn bonuses. */
export const PLAY_LEARN_XP_PER_CORRECT = 25;

export enum PlayLearnSessionStatus {
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
}

export enum PlayLearnMilestoneState {
  LOCKED = 'locked',
  OPEN = 'open',
  SKIPPED = 'skipped',
  COMPLETED = 'completed',
}

export enum PlayLearnSkillState {
  LOCKED = 'locked',
  OPEN = 'open',
  PASSED = 'passed',
}

/** Compared word by word with a fixed Italian text, without the AI. */
export interface PlayLearnMatchCheck {
  kind: 'match';
  target: string;
  /** Lowest match in percent that is correct. */
  minimum: number;
  /** Must all be in the answer. */
  required: string[];
}

/** Judged by the AI. */
export interface PlayLearnJudgeCheck {
  kind: 'judge';
  /** What the student saw. */
  task: Record<string, unknown>;
  /** When an answer is correct. It never goes to the student. */
  guide: string;
  /** Points of the task that get their own tick. */
  goals: string[];
  /** Without every goal the answer is wrong. */
  needsAllGoals?: boolean;
  minWords?: number;
  maxWords?: number;
}

export type PlayLearnOpenCheck = PlayLearnMatchCheck | PlayLearnJudgeCheck;

/** A piece of the answer. "added" is missing from it. */
export interface PlayLearnReviewPart {
  state: 'same' | 'removed' | 'added';
  text: string;
}

/** What the student sees about a spoken or written answer. */
export interface PlayLearnReview {
  /** What the student said or wrote. */
  text: string;
  /** Empty when nothing has to change. */
  parts: PlayLearnReviewPart[];
  /** From 0 to 100. */
  match: number;
  goals: boolean[];
  note: string;
}

/** Each question type uses one or two of these. -1 means not answered. */
export interface PlayLearnAnswerValue {
  index?: number;
  indexes?: number[];
  text?: string;
  texts?: string[];
}
