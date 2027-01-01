import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

import { AiConsentGuard } from '../../ai-consent/ai-consent.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import {
  PlayLearnActivityDateDto,
  SubmitPlayLearnAnswerDto,
  SubmitPlayLearnOpenAnswerDto,
} from '../dto/play-learn-student.dto';
import { PlayLearnProgressService } from '../services/play-learn-progress.service';
import { PlayLearnSessionsService } from '../services/play-learn-sessions.service';
import { PlayLearnSkill } from '../types/play-learn.type';

/** A few minutes of speech from the app. */
const MAX_RECORDING_BYTES = 6 * 1024 * 1024;

/** Play & Learn for students. Free for everyone who is signed in. */
@Controller('play-learn')
@UseGuards(JwtAuthGuard)
export class PlayLearnController {
  constructor(
    private readonly progressService: PlayLearnProgressService,
    private readonly sessionsService: PlayLearnSessionsService,
  ) {}

  @Get('map')
  async getMap(
    @Req() request: AuthenticatedRequest,
    @Query() query: PlayLearnActivityDateDto,
  ) {
    return this.progressService.getMap(
      this.requireUserId(request),
      query.clientActivityDate,
    );
  }

  @Post('milestones/:milestoneId/skip')
  async skipMilestone(
    @Req() request: AuthenticatedRequest,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Query() query: PlayLearnActivityDateDto,
  ) {
    const userId = this.requireUserId(request);
    await this.progressService.skipMilestone(userId, milestoneId);
    return this.progressService.getMap(userId, query.clientActivityDate);
  }

  @Post('milestones/:milestoneId/skills/:skill/sessions')
  async startSession(
    @Req() request: AuthenticatedRequest,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Param('skill', new ParseEnumPipe(PlayLearnSkill)) skill: PlayLearnSkill,
  ) {
    return this.sessionsService.start(
      this.requireUserId(request),
      milestoneId,
      skill,
    );
  }

  @Post('sessions/:sessionId/answers')
  async submitAnswer(
    @Req() request: AuthenticatedRequest,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: SubmitPlayLearnAnswerDto,
  ) {
    return this.sessionsService.answer(
      this.requireUserId(request),
      sessionId,
      dto,
    );
  }

  /** Spoken answers and free written ones. They go to an AI service. */
  @Post('sessions/:sessionId/open-answers')
  @UseGuards(AiConsentGuard)
  @UseInterceptors(
    FileInterceptor('audio', { limits: { fileSize: MAX_RECORDING_BYTES } }),
  )
  async submitOpenAnswer(
    @Req() request: AuthenticatedRequest,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: SubmitPlayLearnOpenAnswerDto,
    @UploadedFile() audio?: { buffer: Buffer },
  ) {
    return this.sessionsService.answerOpen(
      this.requireUserId(request),
      sessionId,
      dto,
      audio?.buffer,
    );
  }

  @Post('sessions/:sessionId/finish')
  async finishSession(
    @Req() request: AuthenticatedRequest,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query() query: PlayLearnActivityDateDto,
  ) {
    return this.sessionsService.finish(
      this.requireUserId(request),
      sessionId,
      query.clientActivityDate,
    );
  }

  private requireUserId(request: AuthenticatedRequest): string {
    const userId = request.user?.id ?? request.user?.sub;
    if (!userId) throw new UnauthorizedException('Login required');
    return userId;
  }
}
