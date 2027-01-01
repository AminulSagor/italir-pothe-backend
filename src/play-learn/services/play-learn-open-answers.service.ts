import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { GeminiLiveService } from '../../ai-tutor/gemini-live.service';
import {
  buildJudgePrompt,
  TRANSCRIBE_PROMPT,
} from '../constants/play-learn-prompts.constant';
import { PLAY_LEARN_STUDENT_TYPES } from '../constants/play-learn-student-types.constant';
import { PlayLearnQuestion } from '../entities/play-learn-question.entity';
import {
  type PlayLearnJudgeCheck,
  type PlayLearnMatchCheck,
  type PlayLearnReview,
  PlayLearnSkill,
} from '../types/play-learn.type';
import {
  compareTexts,
  includesWords,
  matchPercent,
} from '../utils/play-learn-speech.util';
import { splitWords } from '../utils/play-learn-text.util';

const AI_TIMEOUT_MS = 45_000;
const MAX_TEXT_LENGTH = 3000;
/** Lowest match the AI may give a correct answer. */
const CORRECT_MATCH = 70;

interface CheckedAnswer {
  isCorrect: boolean;
  review: PlayLearnReview;
}

/** Checks the answers that have no single solution. */
@Injectable()
export class PlayLearnOpenAnswersService {
  constructor(private readonly geminiService: GeminiLiveService) {}

  async check(
    question: PlayLearnQuestion,
    answer: { text?: string; recording?: Buffer },
  ): Promise<CheckedAnswer> {
    const check = PLAY_LEARN_STUDENT_TYPES[question.type].check?.(
      question.content,
    );
    if (!check) {
      throw new BadRequestException('This question has no open answer.');
    }
    const isSpoken = question.skill === PlayLearnSkill.SPEAKING;
    const text = isSpoken
      ? await this.transcribe(answer.recording)
      : (answer.text ?? '').trim();
    if (!text) throw new BadRequestException('Send text.');

    return check.kind === 'match'
      ? this.compare(check, text)
      : this.judge(check, text, isSpoken);
  }

  /** The recording is not kept. */
  private async transcribe(recording?: Buffer): Promise<string> {
    // The app records AAC in an MP4 file, which starts like this.
    if (recording?.toString('latin1', 4, 8) !== 'ftyp') {
      throw new BadRequestException('Send an M4A recording.');
    }
    const { transcript } = await this.askAi(TRANSCRIBE_PROMPT, {
      operation: 'play_learn_transcribe',
      audio: { data: recording, mimeType: 'audio/m4a' },
    });
    if (typeof transcript !== 'string') throw this.cannotCheck();
    const text = transcript.trim().slice(0, MAX_TEXT_LENGTH);
    if (!/\p{L}/u.test(text)) {
      throw new UnprocessableEntityException(
        'We could not hear you clearly. Please record your answer again.',
      );
    }
    return text;
  }

  private compare(check: PlayLearnMatchCheck, text: string): CheckedAnswer {
    const match = matchPercent(text, check.target);
    const missing = check.required.find(
      (expression) => !includesWords(text, expression),
    );
    const isCorrect = match >= check.minimum && missing === undefined;
    const parts = isCorrect ? [] : compareTexts(text, check.target);
    const added = parts.find((part) => part.state === 'added');
    const watch =
      missing ??
      splitWords(added?.text ?? '')[0]?.replace(/[^\p{L}\p{N}]+$/u, '');
    return {
      isCorrect,
      review: {
        text,
        parts,
        match,
        goals: [],
        note: isCorrect ? 'Clear delivery' : watch ? `Watch “${watch}”` : '',
      },
    };
  }

  private async judge(
    check: PlayLearnJudgeCheck,
    text: string,
    isSpoken: boolean,
  ): Promise<CheckedAnswer> {
    const wordCount = splitWords(text).length;
    if (check.maxWords && wordCount > check.maxWords) {
      throw new BadRequestException(`Use at most ${check.maxWords} words.`);
    }
    const isTooShort = wordCount < (check.minWords ?? 0);

    const result = await this.askAi(
      buildJudgePrompt({ check, answer: text, isSpoken }),
      { operation: 'play_learn_judge' },
    );
    const goals = Array.isArray(result.goals) ? result.goals : [];
    if (
      typeof result.correct !== 'boolean' ||
      goals.length !== check.goals.length ||
      goals.some((goal) => typeof goal !== 'boolean')
    ) {
      throw this.cannotCheck();
    }
    const isCorrect =
      result.correct &&
      !isTooShort &&
      (!check.needsAllGoals || goals.every(Boolean));
    const match = Math.min(100, Math.max(0, Math.round(Number(result.match))));
    const corrected =
      typeof result.corrected === 'string' ? result.corrected.trim() : '';
    const note = typeof result.note === 'string' ? result.note.trim() : '';
    return {
      isCorrect,
      review: {
        text,
        parts: isCorrect || !corrected ? [] : compareTexts(text, corrected),
        match: isCorrect
          ? Math.max(CORRECT_MATCH, match || 0)
          : Math.min(CORRECT_MATCH - 1, match || 0),
        goals: goals as boolean[],
        note: isTooShort
          ? `Write at least ${check.minWords} words`
          : note.slice(0, 60),
      },
    };
  }

  private async askAi(
    prompt: string,
    options: {
      operation: string;
      audio?: { data: Buffer; mimeType: string };
    },
  ): Promise<Record<string, unknown>> {
    try {
      return await this.geminiService.generateJson(prompt, {
        ...options,
        temperature: 0,
        timeoutMs: AI_TIMEOUT_MS,
      });
    } catch {
      // The reason is in the log of the service.
      throw this.cannotCheck();
    }
  }

  private cannotCheck() {
    return new ServiceUnavailableException(
      'Your answer could not be checked right now. Please try again.',
    );
  }
}
