import { Controller, Get, Post, UseGuards } from '@nestjs/common';

import { Roles } from 'src/common/decorators/roles.decorator';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { UserRole } from 'src/users/entities/user.entity';

import { CefrQuestionBankService } from '../services/cefr-question-bank.service';

@Controller('admin/cefr/questions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminCefrQuestionsController {
  constructor(private readonly questionBankService: CefrQuestionBankService) {}

  @Get('stock')
  async getStock() {
    return this.questionBankService.getStock();
  }

  /** Starts paid AI calls until every level holds 100 questions. */
  @Post('starter')
  startStarterBank() {
    return this.questionBankService.startStarterBank();
  }
}
