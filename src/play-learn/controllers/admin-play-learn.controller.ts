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
  Patch,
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
  SavePlayLearnMilestoneDto,
  SavePlayLearnRegionDto,
} from '../dto/play-learn-map.dto';
import {
  CheckPlayLearnQuestionsDto,
  CreatePlayLearnQuestionDto,
  CreatePlayLearnQuestionsDto,
  PlayLearnMilestoneQuestionListQueryDto,
  PlayLearnQuestionListQueryDto,
  SetPlayLearnPassMarkDto,
  UpdatePlayLearnQuestionDto,
  UpdatePlayLearnQuestionStatusDto,
} from '../dto/play-learn-question.dto';
import { PlayLearnStudentListQueryDto } from '../dto/play-learn-student-list.dto';
import { PlayLearnMapService } from '../services/play-learn-map.service';
import { PlayLearnQuestionsService } from '../services/play-learn-questions.service';
import { PlayLearnStudentsService } from '../services/play-learn-students.service';
import { PlayLearnTrailsService } from '../services/play-learn-trails.service';
import { PlayLearnSkill } from '../types/play-learn.type';

@Controller('admin/play-learn')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminPlayLearnController {
  constructor(
    private readonly mapService: PlayLearnMapService,
    private readonly questionsService: PlayLearnQuestionsService,
    private readonly studentsService: PlayLearnStudentsService,
    private readonly trailsService: PlayLearnTrailsService,
  ) {}

  @Get('students')
  async getStudents(@Query() query: PlayLearnStudentListQueryDto) {
    return this.studentsService.list(query);
  }

  @Get('map')
  async getMap() {
    return this.mapService.getMap();
  }

  @Post('regions')
  async createRegion(@Body() dto: SavePlayLearnRegionDto) {
    return this.mapService.createRegion(dto);
  }

  @Put('regions/:regionId')
  async updateRegion(
    @Param('regionId', ParseUUIDPipe) regionId: string,
    @Body() dto: SavePlayLearnRegionDto,
  ) {
    return this.mapService.updateRegion(regionId, dto);
  }

  @Post('regions/:regionId/milestones')
  async createMilestone(
    @Param('regionId', ParseUUIDPipe) regionId: string,
    @Body() dto: SavePlayLearnMilestoneDto,
  ) {
    return this.mapService.createMilestone(regionId, dto);
  }

  @Get('milestones/:milestoneId')
  async getMilestone(@Param('milestoneId', ParseUUIDPipe) milestoneId: string) {
    return this.questionsService.getHub(milestoneId);
  }

  @Put('milestones/:milestoneId')
  async updateMilestone(
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Body() dto: SavePlayLearnMilestoneDto,
  ) {
    return this.mapService.updateMilestone(milestoneId, dto);
  }

  @Get('milestones/:milestoneId/questions')
  async getMilestoneQuestions(
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Query() query: PlayLearnMilestoneQuestionListQueryDto,
  ) {
    return this.questionsService.listAll(milestoneId, query);
  }

  @Get('milestones/:milestoneId/skills/:skill/questions')
  async getQuestions(
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Param('skill', new ParseEnumPipe(PlayLearnSkill)) skill: PlayLearnSkill,
    @Query() query: PlayLearnQuestionListQueryDto,
  ) {
    return this.questionsService.list(milestoneId, skill, query);
  }

  @Post('milestones/:milestoneId/skills/:skill/questions')
  async createQuestion(
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Param('skill', new ParseEnumPipe(PlayLearnSkill)) skill: PlayLearnSkill,
    @Body() dto: CreatePlayLearnQuestionDto,
  ) {
    return this.questionsService.create(milestoneId, skill, dto);
  }

  @Post('skills/:skill/questions/check')
  @HttpCode(HttpStatus.OK)
  checkQuestions(
    @Param('skill', new ParseEnumPipe(PlayLearnSkill)) skill: PlayLearnSkill,
    @Body() dto: CheckPlayLearnQuestionsDto,
  ) {
    return this.questionsService.checkMany(skill, dto);
  }

  @Post('milestones/:milestoneId/skills/:skill/questions/bulk')
  async createQuestions(
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Param('skill', new ParseEnumPipe(PlayLearnSkill)) skill: PlayLearnSkill,
    @Body() dto: CreatePlayLearnQuestionsDto,
  ) {
    return this.questionsService.createMany(milestoneId, skill, dto);
  }

  @Put('milestones/:milestoneId/skills/:skill/pass-mark')
  async setPassMark(
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Param('skill', new ParseEnumPipe(PlayLearnSkill)) skill: PlayLearnSkill,
    @Body() dto: SetPlayLearnPassMarkDto,
  ) {
    return this.trailsService.setPassMark(milestoneId, skill, dto.passMark);
  }

  @Post('milestones/:milestoneId/skills/:skill/publish')
  async publish(
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Param('skill', new ParseEnumPipe(PlayLearnSkill)) skill: PlayLearnSkill,
  ) {
    return this.trailsService.publish(milestoneId, skill);
  }

  @Get('questions/:questionId')
  async getQuestion(@Param('questionId', ParseUUIDPipe) questionId: string) {
    return this.questionsService.getOne(questionId);
  }

  @Put('questions/:questionId')
  async updateQuestion(
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() dto: UpdatePlayLearnQuestionDto,
  ) {
    return this.questionsService.update(questionId, dto);
  }

  @Patch('questions/:questionId/status')
  async updateQuestionStatus(
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() dto: UpdatePlayLearnQuestionStatusDto,
  ) {
    return this.questionsService.updateStatus(questionId, dto.status);
  }

  @Delete('questions/:questionId')
  async deleteQuestion(@Param('questionId', ParseUUIDPipe) questionId: string) {
    return this.questionsService.remove(questionId);
  }
}
