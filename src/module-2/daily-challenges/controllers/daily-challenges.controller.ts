import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';

import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from 'src/common/interfaces/authenticated-request.interface';
import {
  ClaimDailyChallengeTaskDto,
  DailyChallengeQueryDto,
  OpenDailyChestDto,
  RecordLearningActivityDto,
  RestoreStreakDto,
  StreakHistoryQueryDto,
} from '../dto/daily-challenge.dto';
import { DailyChallengesService } from '../services/daily-challenges.service';
import { StreakHistoryService } from '../services/streak-history.service';

@Controller('daily-challenges')
@UseGuards(JwtAuthGuard)
export class DailyChallengesController {
  constructor(
    private readonly dailyChallengesService: DailyChallengesService,
    private readonly streakHistoryService: StreakHistoryService,
  ) {}

  @Get('today')
  async getToday(
    @Query() query: DailyChallengeQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.dailyChallengesService.getToday(
      this.getCurrentUser(request),
      query.date,
    );
  }

  @Get('streak-history')
  async getStreakHistory(
    @Query() query: StreakHistoryQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.streakHistoryService.getHistory(
      this.getCurrentUser(request).id,
      query.from,
      query.to,
    );
  }

  @Post('activity')
  async recordActivity(
    @Body() dto: RecordLearningActivityDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.dailyChallengesService.recordActivity(
      this.getCurrentUser(request),
      dto,
    );
  }

  @Post('tasks/claim')
  async claimTask(
    @Body() dto: ClaimDailyChallengeTaskDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.dailyChallengesService.claimTask(
      this.getCurrentUser(request),
      dto.taskKey,
      dto.challengeDate,
    );
  }

  @Post('chest/open')
  async openDailyChest(
    @Body() dto: OpenDailyChestDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.dailyChallengesService.openDailyChest(
      this.getCurrentUser(request),
      dto.challengeDate,
    );
  }

  @Post('streak/restore')
  async restoreStreak(
    @Body() dto: RestoreStreakDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.dailyChallengesService.restoreStreak(
      this.getCurrentUser(request),
      dto.freezeCount,
      dto.challengeDate,
    );
  }

  private getCurrentUser(request: AuthenticatedRequest) {
    const id = request.user?.id ?? request.user?.sub;

    if (!id) {
      throw new UnauthorizedException('Authenticated user not found');
    }

    return { id };
  }
}
