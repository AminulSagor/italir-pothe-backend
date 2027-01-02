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
  UseGuards,
} from '@nestjs/common';

import { AiConsentGuard } from '../../ai-consent/ai-consent.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import { SaveCilsAnswerDto, SubmitCilsModuleDto } from '../dto/cils-exam.dto';
import { CilsExamsService } from '../services/cils-exams.service';
import { CilsSkill } from '../types/cils-exam.type';

@Controller('cils/exams')
@UseGuards(JwtAuthGuard)
export class CilsExamsController {
  constructor(private readonly examsService: CilsExamsService) {}

  /** The AI marks the writing and speaking modules, so it needs consent. */
  @Post()
  @UseGuards(AiConsentGuard)
  async prepareExam(@Req() request: AuthenticatedRequest) {
    return this.examsService.prepare(this.requireUserId(request));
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

  private requireUserId(request: AuthenticatedRequest): string {
    const userId = request.user?.id ?? request.user?.sub;
    if (!userId) {
      throw new UnauthorizedException('Authenticated user is required');
    }
    return userId;
  }
}
