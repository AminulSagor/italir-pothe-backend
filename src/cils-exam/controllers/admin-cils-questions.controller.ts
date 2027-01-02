import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';

import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { UserRole } from '../../users/entities/user.entity';
import {
  CilsBulkSetsDto,
  CilsSetListQueryDto,
  CreateCilsSetDto,
  UpdateCilsSetDto,
} from '../dto/cils-question-set.dto';
import { CilsQuestionSetsService } from '../services/cils-question-sets.service';
import { CilsSkill } from '../types/cils-exam.type';

@Controller('admin/cils/question-sets')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminCilsQuestionsController {
  constructor(private readonly setsService: CilsQuestionSetsService) {}

  @Get()
  async getSets(@Query() query: CilsSetListQueryDto) {
    return this.setsService.list(query);
  }

  @Get('stats')
  async getStats() {
    return this.setsService.getStats();
  }

  @Post()
  async createSet(@Body() dto: CreateCilsSetDto) {
    return this.setsService.create(dto);
  }

  @Post('bulk/:skill/check')
  @HttpCode(HttpStatus.OK)
  checkSets(
    @Param('skill', new ParseEnumPipe(CilsSkill)) skill: CilsSkill,
    @Body() dto: CilsBulkSetsDto,
  ) {
    return this.setsService.checkMany(skill, dto);
  }

  @Post('bulk/:skill')
  async createSets(
    @Param('skill', new ParseEnumPipe(CilsSkill)) skill: CilsSkill,
    @Body() dto: CilsBulkSetsDto,
  ) {
    return this.setsService.createMany(skill, dto);
  }

  @Get(':setId')
  async getSet(@Param('setId', ParseUUIDPipe) setId: string) {
    return this.setsService.getOne(setId);
  }

  @Put(':setId')
  async updateSet(
    @Param('setId', ParseUUIDPipe) setId: string,
    @Body() dto: UpdateCilsSetDto,
  ) {
    return this.setsService.update(setId, dto);
  }

  @Delete(':setId')
  async deleteSet(@Param('setId', ParseUUIDPipe) setId: string) {
    return this.setsService.remove(setId);
  }
}
