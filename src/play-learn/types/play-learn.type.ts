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
