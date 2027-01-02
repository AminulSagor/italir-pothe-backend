export enum CilsSkill {
  LISTENING = 'listening',
  READING = 'reading',
  WRITING = 'writing',
  SPEAKING = 'speaking',
}

/** Order of the four modules in an exam. */
export const CILS_SKILL_ORDER = [
  CilsSkill.LISTENING,
  CilsSkill.READING,
  CilsSkill.WRITING,
  CilsSkill.SPEAKING,
] as const;

/** Every module has two parts ("prove"). */
export const CILS_PARTS = [1, 2] as const;
export type CilsPart = (typeof CILS_PARTS)[number];

export enum CilsSetStatus {
  DRAFT = 'draft',
  /** New exams can get this set. */
  PUBLISHED = 'published',
}

export enum CilsMediaStatus {
  /** This part has no audio or picture. */
  NONE = 'none',
  MISSING = 'missing',
  UPLOADED = 'uploaded',
}

export type CilsSetContent = Record<string, unknown>;
