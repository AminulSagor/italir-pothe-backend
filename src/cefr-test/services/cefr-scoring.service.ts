import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import { GeminiLiveService } from '../../ai-tutor/gemini-live.service';
import {
  buildResultWriterPrompt,
  buildSpeakingScorerPrompt,
  buildWrittenGraderPrompt,
} from '../constants/cefr-test-prompts.constant';
import { CefrLevel } from '../types/cefr-test.type';
import { toCefrLevel } from '../utils/cefr-level.util';

const AI_TIMEOUT_MS = 60_000;
const RATINGS = [
  'range',
  'accuracy',
  'fluency',
  'interaction',
  'coherence',
] as const;

export interface CefrSpeakingScore {
  level: CefrLevel;
  ratings: Record<(typeof RATINGS)[number], number>;
  strength: string;
  improve: string;
}

export interface CefrSkillFeedback {
  strength: string;
  improve: string;
}

export interface CefrFeedback {
  speaking: CefrSkillFeedback;
  vocabulary: CefrSkillFeedback;
  grammar: CefrSkillFeedback;
  nextStep: string;
}

@Injectable()
export class CefrScoringService {
  private readonly logger = new Logger(CefrScoringService.name);

  constructor(private readonly geminiService: GeminiLiveService) {}

  /**
   * Rates twice. When the two levels differ a third rating decides and the
   * middle one is used. Returns null when the speech cannot be rated.
   */
  async scoreSpeaking(
    turns: Array<{ speaker: string; text: string }>,
  ): Promise<CefrSpeakingScore | null> {
    const scores = await Promise.all([
      this.rateSpeaking(turns),
      this.rateSpeaking(turns),
    ]);
    if (scores[0]?.level !== scores[1]?.level) {
      scores.push(await this.rateSpeaking(turns));
    }
    const ratable = scores
      .filter((score): score is CefrSpeakingScore => score !== null)
      .sort((a, b) => a.level.localeCompare(b.level));
    if (ratable.length < 2) return null;
    return ratable[Math.floor((ratable.length - 1) / 2)];
  }

  async gradeWritten(
    items: Parameters<typeof buildWrittenGraderPrompt>[0],
  ): Promise<Map<number, boolean>> {
    const response = await this.geminiService.generateJson(
      buildWrittenGraderPrompt(items),
      {
        operation: 'cefr_written_grader',
        temperature: 0,
        timeoutMs: AI_TIMEOUT_MS,
      },
    );
    const grades = new Map<number, boolean>();
    for (const entry of Array.isArray(response.results)
      ? response.results
      : []) {
      const result = entry as { position?: unknown; correct?: unknown } | null;
      if (typeof result?.correct === 'boolean') {
        grades.set(Number(result.position), result.correct);
      }
    }
    if (items.some((item) => !grades.has(item.position))) {
      throw new ServiceUnavailableException(
        'Your answers could not be checked. Please try again.',
      );
    }
    return grades;
  }

  /** The levels are already final here, so an AI failure must not block. */
  async writeFeedback(
    params: Parameters<typeof buildResultWriterPrompt>[0],
  ): Promise<CefrFeedback> {
    let response: Record<string, unknown> = {};
    try {
      response = await this.geminiService.generateJson(
        buildResultWriterPrompt(params),
        {
          operation: 'cefr_result_writer',
          temperature: 0.3,
          timeoutMs: AI_TIMEOUT_MS,
        },
      );
    } catch (error) {
      this.logger.warn(
        `CEFR feedback fell back to standard text: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const skill = (
      key: string,
      strength: string,
      improve: string,
    ): CefrSkillFeedback => {
      const value = response[key] as Partial<CefrSkillFeedback> | undefined;
      return {
        strength: this.readText(value?.strength) || strength,
        improve: this.readText(value?.improve) || improve,
      };
    };
    return {
      speaking: skill(
        'speaking',
        params.speakingStrength ||
          `You can speak Italian at ${params.speakingLevel} level.`,
        params.speakingImprove || 'Practise speaking a little every day.',
      ),
      vocabulary: skill(
        'vocabulary',
        `Your vocabulary is at ${params.vocabularyLevel} level.`,
        'Learn new words together with an example sentence.',
      ),
      grammar: skill(
        'grammar',
        `Your grammar is at ${params.grammarLevel} level.`,
        'Review the questions you found difficult.',
      ),
      nextStep:
        this.readText(response.nextStep) ||
        `Keep practising ${params.finalLevel} topics to reach the next step.`,
    };
  }

  private async rateSpeaking(
    turns: Array<{ speaker: string; text: string }>,
  ): Promise<CefrSpeakingScore | null> {
    const response = await this.geminiService.generateJson(
      buildSpeakingScorerPrompt(turns),
      {
        operation: 'cefr_speaking_scorer',
        temperature: 0.1,
        timeoutMs: AI_TIMEOUT_MS,
      },
    );
    if (response.ratable === false) return null;
    const ratings = {} as CefrSpeakingScore['ratings'];
    for (const key of RATINGS) {
      const value = response[key];
      if (typeof value !== 'number' || value < 0 || value > 6) {
        throw new ServiceUnavailableException(
          'Your speaking could not be scored. Please try again.',
        );
      }
      ratings[key] = value;
    }
    const sum = RATINGS.reduce((total, key) => total + ratings[key], 0);
    return {
      level: toCefrLevel(Math.round(sum / RATINGS.length)),
      ratings,
      strength: this.readText(response.strength),
      improve: this.readText(response.improve),
    };
  }

  private readText(value: unknown): string {
    return typeof value === 'string' ? value.trim().slice(0, 500) : '';
  }
}
