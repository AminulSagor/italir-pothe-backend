import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';

import { Roles } from 'src/common/decorators/roles.decorator';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import type { AuthenticatedRequest } from 'src/common/interfaces/authenticated-request.interface';
import { UserRole } from 'src/users/entities/user.entity';
import {
  AdminSurvivalSituationQueryDto,
  CreateSurvivalSentenceDto,
  CreateSurvivalSituationDto,
  UpdateSurvivalMainGuideDto,
  UpdateSurvivalSentenceDto,
  UpdateSurvivalSituationDto,
} from '../dto/admin-survival.dto';
import { SurvivalSentenceQueryDto } from '../dto/survival.dto';
import { AdminSurvivalService } from '../services/admin-survival.service';
import { SurvivalSentencesService } from '../services/survival-sentences.service';

@Controller('admin/survival-italian')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminSurvivalController {
  constructor(
    private readonly adminSurvivalService: AdminSurvivalService,
    private readonly sentencesService: SurvivalSentencesService,
  ) {}

  @Get('main-guide')
  async getMainGuide() {
    return this.adminSurvivalService.getMainGuide();
  }

  @Patch('main-guide')
  async saveMainGuide(
    @Body() dto: UpdateSurvivalMainGuideDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.adminSurvivalService.saveMainGuide(
      dto,
      this.getAdminId(request),
    );
  }

  @Delete('main-guide')
  async deleteMainGuide() {
    return this.adminSurvivalService.deleteMainGuide();
  }

  @Post('situations/:id/sentences')
  async createSentence(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateSurvivalSentenceDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.sentencesService.create(id, dto, this.getAdminId(request));
  }

  @Get('situations/:id/sentences')
  async findSentences(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: SurvivalSentenceQueryDto,
  ) {
    return this.sentencesService.findAll(id, query);
  }

  @Patch('sentences/:sentenceId')
  async updateSentence(
    @Param('sentenceId', ParseUUIDPipe) sentenceId: string,
    @Body() dto: UpdateSurvivalSentenceDto,
  ) {
    return this.sentencesService.update(sentenceId, dto);
  }

  @Delete('sentences/:sentenceId')
  async deleteSentence(@Param('sentenceId', ParseUUIDPipe) sentenceId: string) {
    return this.sentencesService.delete(sentenceId);
  }

  @Post('situations')
  async create(
    @Body() dto: CreateSurvivalSituationDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.adminSurvivalService.create(dto, this.getAdminId(request));
  }

  @Get('situations/summary')
  async getSummaryMetrics() {
    return this.adminSurvivalService.getSummaryMetrics();
  }

  @Get('situations')
  async findAll(@Query() query: AdminSurvivalSituationQueryDto) {
    return this.adminSurvivalService.findAll(query);
  }

  @Get('situations/:id')
  async findOne(@Param('id') id: string) {
    return this.adminSurvivalService.findOne(id);
  }

  @Patch('situations/:id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateSurvivalSituationDto,
  ) {
    return this.adminSurvivalService.update(id, dto);
  }

  @Delete('situations/:id')
  async delete(@Param('id') id: string) {
    return this.adminSurvivalService.delete(id);
  }

  private getAdminId(request: AuthenticatedRequest) {
    const id = request.user?.id ?? request.user?.sub;

    if (!id) {
      throw new UnauthorizedException('Authenticated admin not found');
    }

    return id;
  }
}
