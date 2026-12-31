import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';

import { AiConsentGuard } from '../../ai-consent/ai-consent.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import {
  SubmitCefrAnswerDto,
  SubmitCefrSpeakingDto,
} from '../dto/cefr-test.dto';
import { CefrTestService } from '../services/cefr-test.service';

@Controller('cefr/tests')
@UseGuards(JwtAuthGuard)
export class CefrTestsController {
  constructor(private readonly testService: CefrTestService) {}

  @Get('access')
  async getAccess(@Req() request: AuthenticatedRequest) {
    return this.testService.getAccess(this.requireUserId(request));
  }

  @Post()
  @UseGuards(AiConsentGuard)
  async startTest(@Req() request: AuthenticatedRequest) {
    return this.testService.startTest(this.requireUserId(request));
  }

  @Get(':testId')
  async getTest(
    @Req() request: AuthenticatedRequest,
    @Param('testId', ParseUUIDPipe) testId: string,
  ) {
    return this.testService.getTest(this.requireUserId(request), testId);
  }

  @Post(':testId/speaking/session')
  @UseGuards(AiConsentGuard)
  async startSpeakingSession(
    @Req() request: AuthenticatedRequest,
    @Param('testId', ParseUUIDPipe) testId: string,
  ) {
    return this.testService.startSpeakingSession(
      this.requireUserId(request),
      testId,
    );
  }

  @Post(':testId/speaking')
  @UseGuards(AiConsentGuard)
  async submitSpeaking(
    @Req() request: AuthenticatedRequest,
    @Param('testId', ParseUUIDPipe) testId: string,
    @Body() dto: SubmitCefrSpeakingDto,
  ) {
    return this.testService.submitSpeaking(
      this.requireUserId(request),
      testId,
      dto.turns,
    );
  }

  @Post(':testId/answers')
  @UseGuards(AiConsentGuard)
  async submitAnswer(
    @Req() request: AuthenticatedRequest,
    @Param('testId', ParseUUIDPipe) testId: string,
    @Body() dto: SubmitCefrAnswerDto,
  ) {
    return this.testService.submitAnswer(
      this.requireUserId(request),
      testId,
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
