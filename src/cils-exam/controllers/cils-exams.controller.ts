import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Put,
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
  SaveCilsAnswerDto,
  StartCilsTalkDto,
  SubmitCilsModuleDto,
} from '../dto/cils-exam.dto';
import { CilsExamsService } from '../services/cils-exams.service';
import { CilsResultsService } from '../services/cils-results.service';
import { CilsSpeakingService } from '../services/cils-speaking.service';
import type { CilsPart } from '../types/cils-exam.type';
import { CilsSkill } from '../types/cils-exam.type';

/** Five minutes of speech in WAV, the largest format of the app. */
const MAX_RECORDING_BYTES = 12 * 1024 * 1024;

enum SpeakingPart {
  ROLEPLAY = '1',
  MONOLOGUE = '2',
}

@Controller('cils/exams')
@UseGuards(JwtAuthGuard)
export class CilsExamsController {
  constructor(
    private readonly examsService: CilsExamsService,
    private readonly speakingService: CilsSpeakingService,
    private readonly resultsService: CilsResultsService,
  ) {}

  /** The AI marks the writing and speaking modules, so it needs consent. */
  @Post()
  @UseGuards(AiConsentGuard)
  async prepareExam(@Req() request: AuthenticatedRequest) {
    return this.examsService.prepare(this.requireUserId(request));
  }

  @Get()
  async getHistory(@Req() request: AuthenticatedRequest) {
    return this.resultsService.getHistory(this.requireUserId(request));
  }

  @Get(':examId/result')
  async getResult(
    @Req() request: AuthenticatedRequest,
    @Param('examId', ParseUUIDPipe) examId: string,
  ) {
    return this.resultsService.getResult(this.requireUserId(request), examId);
  }

  @Get(':examId')
  async getExam(
    @Req() request: AuthenticatedRequest,
    @Param('examId', ParseUUIDPipe) examId: string,
  ) {
    return this.examsService.getState(this.requireUserId(request), examId);
  }

  @Post(':examId/begin')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AiConsentGuard)
  async beginExam(
    @Req() request: AuthenticatedRequest,
    @Param('examId', ParseUUIDPipe) examId: string,
  ) {
    return this.examsService.begin(this.requireUserId(request), examId);
  }

  @Post(':examId/modules/:skill/skip-break')
  @HttpCode(HttpStatus.OK)
  async skipBreak(
    @Req() request: AuthenticatedRequest,
    @Param('examId', ParseUUIDPipe) examId: string,
    @Param('skill', new ParseEnumPipe(CilsSkill)) skill: CilsSkill,
  ) {
    return this.examsService.skipBreak(
      this.requireUserId(request),
      examId,
      skill,
    );
  }

  @Put(':examId/modules/:skill/answer')
  async saveAnswer(
    @Req() request: AuthenticatedRequest,
    @Param('examId', ParseUUIDPipe) examId: string,
    @Param('skill', new ParseEnumPipe(CilsSkill)) skill: CilsSkill,
    @Body() dto: SaveCilsAnswerDto,
  ) {
    return this.examsService.saveAnswer(
      this.requireUserId(request),
      examId,
      skill,
      dto,
    );
  }

  @Post(':examId/modules/:skill/submit')
  @HttpCode(HttpStatus.OK)
  async submitModule(
    @Req() request: AuthenticatedRequest,
    @Param('examId', ParseUUIDPipe) examId: string,
    @Param('skill', new ParseEnumPipe(CilsSkill)) skill: CilsSkill,
    @Body() dto: SubmitCilsModuleDto,
  ) {
    return this.examsService.submitModule(
      this.requireUserId(request),
      examId,
      skill,
      dto,
    );
  }

  /** Opens a talk with the AI examiner. */
  @Post(':examId/speaking/:part/session')
  @UseGuards(AiConsentGuard)
  async startTalk(
    @Req() request: AuthenticatedRequest,
    @Param('examId', ParseUUIDPipe) examId: string,
    @Param('part', new ParseEnumPipe(SpeakingPart)) part: SpeakingPart,
    @Body() dto: StartCilsTalkDto,
  ) {
    return this.speakingService.startSession(
      this.requireUserId(request),
      examId,
      Number(part) as CilsPart,
      dto.choice,
    );
  }

  /** Can also arrive after the exam has ended. */
  @Post(':examId/speaking/:part/recording')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('audio', { limits: { fileSize: MAX_RECORDING_BYTES } }),
  )
  async saveRecording(
    @Req() request: AuthenticatedRequest,
    @Param('examId', ParseUUIDPipe) examId: string,
    @Param('part', new ParseEnumPipe(SpeakingPart)) part: SpeakingPart,
    @UploadedFile() audio?: { buffer: Buffer },
  ) {
    return this.speakingService.saveRecording(
      this.requireUserId(request),
      examId,
      Number(part) as CilsPart,
      audio?.buffer,
    );
  }

  private requireUserId(request: AuthenticatedRequest): string {
    const userId = request.user?.id ?? request.user?.sub;
    if (!userId) {
      throw new UnauthorizedException('Authenticated user is required');
    }
    return userId;
  }
}
