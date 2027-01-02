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

/** What a student answered in one part. */
export type CilsResponse = Record<string, unknown>;

export enum CilsExamStatus {
  /** The questions are chosen, but the time has not started. */
  PREPARED = 'prepared',
  IN_PROGRESS = 'in_progress',
  /** Finished by the student or by the clock. Waits for its marks. */
  GRADING = 'grading',
  /** The marks are ready, but the student does not see them yet. */
  GRADED = 'graded',
  PUBLISHED = 'published',
}

/** The student can still work in these. */
export const CILS_OPEN_STATUSES: readonly CilsExamStatus[] = [
  CilsExamStatus.PREPARED,
  CilsExamStatus.IN_PROGRESS,
];

/** What an exam was paid with. */
export enum CilsChargeSource {
  FREE = 'free',
  CREDIT = 'credit',
}

export type CilsModuleScores = Record<CilsSkill, number>;

/** Marks of the admin, such as {"writing2": 4.5}. The other parts keep the AI mark. */
export type CilsAdminMarks = Partial<Record<`${CilsSkill}${CilsPart}`, number>>;

/** One thing said in the speaking module. */
export interface CilsSpeakingTurn {
  speaker: 'examiner' | 'student';
  text: string;
}
