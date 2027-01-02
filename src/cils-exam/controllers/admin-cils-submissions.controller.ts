import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import { UserRole } from '../../users/entities/user.entity';
import {
  CilsSubmissionsQueryDto,
  SaveCilsMarksDto,
} from '../dto/cils-submission.dto';
import { CilsGradingService } from '../services/cils-grading.service';
import { CilsSubmissionsService } from '../services/cils-submissions.service';

const readAdminId = (request: AuthenticatedRequest): string | null =>
  request.user?.id ?? request.user?.sub ?? null;

@Controller('admin/cils/submissions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminCilsSubmissionsController {
  constructor(
    private readonly submissionsService: CilsSubmissionsService,
    private readonly gradingService: CilsGradingService,
  ) {}

  @Get()
  async getSubmissions(@Query() query: CilsSubmissionsQueryDto) {
    return this.submissionsService.list(query);
  }

  /** Marks the exams again that the AI could not mark before. */
  @Post('recheck')
  @HttpCode(HttpStatus.OK)
  async recheck() {
    return this.gradingService.retryNow();
  }

  @Get(':id')
  async getSubmission(@Param('id', ParseUUIDPipe) id: string) {
    return this.submissionsService.getDetails(id);
  }

  /** Keeps the marks without showing them to the student. */
  @Put(':id/marks')
  async saveMarks(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveCilsMarksDto,
  ) {
    return this.submissionsService.saveMarks(readAdminId(request), id, dto);
  }

  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  async publish(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveCilsMarksDto,
  ) {
    return this.submissionsService.publish(readAdminId(request), id, dto);
  }
}
