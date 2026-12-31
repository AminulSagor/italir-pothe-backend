import { CefrLevel } from '../types/cefr-test.type';
import type { CefrQuestionTypeSpec } from './cefr-question-types.constant';

const LEVEL_GUIDE: Record<CefrLevel, string> = {
  [CefrLevel.A1]:
    'very common words, presente, articles, simple personal and daily topics',
  [CefrLevel.A2]:
    'routine topics, passato prossimo, imperfetto basics, direct pronouns, common prepositions',
  [CefrLevel.B1]:
    'familiar topics with reasons and opinions, passato prossimo vs imperfetto, futuro, condizionale presente, ci and ne',
  [CefrLevel.B2]:
    'abstract and work topics, congiuntivo, periodo ipotetico, passive, combined pronouns, precise connectors',
  [CefrLevel.C1]:
    'complex topics, all moods and sequence of tenses, nominalisation, register changes, less common vocabulary',
  [CefrLevel.C2]:
    'near-native precision, fine shades of meaning, rare structures, literary, legal or academic vocabulary',
};

export const buildQuestionWriterPrompt = (params: {
  level: CefrLevel;
  specs: CefrQuestionTypeSpec[];
  existing: string[];
}): string => `ROLE
You write test questions in Italian for learners of Italian. All instructions and meanings are in English.

TASK
Write ${params.specs.length} questions for CEFR level ${params.level}: exactly one for each question type listed below.
Level ${params.level} means: ${LEVEL_GUIDE[params.level]}.
The screens are fixed. Use exactly the same JSON fields as each example and add no others. The examples show the shape only; their difficulty is NOT the target level.

QUESTION TYPES
${params.specs
  .map(
    (spec) => `Type ${spec.type}: ${spec.name} (tests ${spec.skill})
Rule: ${spec.rule}
Example: ${JSON.stringify(spec.example)}`,
  )
  .join('\n\n')}

RULES
1. Test ONE point that a ${params.level} student should know and the level below usually does not. Every other word must be at or below ${params.level}.
2. Exactly one answer can be correct. Check each wrong option and make sure it cannot be right.
3. Wrong options must be mistakes real learners make, of similar length.
4. Use everyday, work, study or public life in Italy.
5. Write natural standard Italian. No jokes, trick questions or regional words. Use idioms only where the type rule allows them.
6. Write meanings in simple English.
7. Nothing in the question may give away the answer.
8. No religion, politics, health conditions, legal status or other private topics.
9. Do not repeat or slightly change any of these existing questions:
${params.existing.length ? params.existing.map((entry) => `- ${entry}`).join('\n') : '- none'}

Return only this JSON:
{"questions":[{"type":1,"content":{},"answer":{}}]}`;

export const buildQuestionCheckerPrompt = (params: {
  level: CefrLevel;
  questions: Array<{
    index: number;
    spec: CefrQuestionTypeSpec;
    content: Record<string, unknown>;
  }>;
}): string => `ROLE
You check Italian test questions before students see them. Be strict: a rejected good question costs little, an accepted bad one gives wrong levels.

QUESTIONS
Intended level: ${params.level}. Options are in random order.
${params.questions
  .map(
    ({ index, spec, content }) => `Question ${index} (${spec.name}, tests ${spec.skill})
How it works: ${spec.rule}
Answer shape: ${JSON.stringify(spec.example.answer)} (shape only, from another question)
${JSON.stringify(content)}`,
  )
  .join('\n\n')}

FOR EACH QUESTION
1. Solve it yourself and write your solution in "answer", using the answer shape and copying the choices exactly.
2. In "otherPossibleAnswers" list every other answer a native speaker could also accept.
3. "italianOk": the Italian is natural and correct. Ignore the deliberate error in error spotting and the wrong options.
4. "englishOk": the English is clear and correct.
5. "realLevel": the real level of the point tested: A1, A2, B1, B2, C1 or C2.
6. "answerGivenAway": true if anything shown gives away the answer.

Return only this JSON:
{"results":[{"index":0,"answer":{},"otherPossibleAnswers":[],"italianOk":true,"englishOk":true,"realLevel":"${params.level}","answerGivenAway":false}]}`;
