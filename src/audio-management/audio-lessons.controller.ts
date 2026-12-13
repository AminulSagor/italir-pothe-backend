import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface';
import { UserRole } from '../users/entities/user.entity';
import {
  AudioLessonListQueryDto,
  BulkDeleteAudioLessonsDto,
  BulkUpdateAudioLessonStatusDto,
  CreateAudioGroupDto,
  CreateAudioLessonDto,
  UpdateAudioLessonDto,
  UpdateAudioLessonStatusDto,
} from './dto/audio-lesson.dto';
import { AudioLessonsService } from './services/audio-lessons.service';
import type { UploadedAudioFile } from './services/audio-processing.service';

const audioUploadInterceptor = FileInterceptor('audio', {
  limits: { fileSize: 50 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    if (!file.mimetype.startsWith('audio/')) {
      return callback(
        new BadRequestException('Only audio files are allowed.'),
        false,
      );
    }
    callback(null, true);
  },
});

@Controller('audio-lessons')
export class PublicAudioLessonsController {
  constructor(private readonly audioLessonsService: AudioLessonsService) {}

  @Get(':slug')
  async getPublicAudioLesson(@Param('slug') slug: string) {
    return this.audioLessonsService.getPublic(slug);
  }
}

@Controller('admin/audio-lessons')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminAudioLessonsController {
  constructor(private readonly audioLessonsService: AudioLessonsService) {}

  @Post()
  @UseInterceptors(audioUploadInterceptor)
  async create(
    @Body() dto: CreateAudioLessonDto,
    @UploadedFile() audio: UploadedAudioFile | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.audioLessonsService.create(
      dto,
      audio,
      this.getAdminId(request),
    );
  }

  @Get()
  async list(@Query() query: AudioLessonListQueryDto) {
    return this.audioLessonsService.list(query);
  }

  @Get('groups/options')
  async listGroups() {
    return this.audioLessonsService.listGroups();
  }

  @Post('groups/options')
  async createGroup(@Body() dto: CreateAudioGroupDto) {
    return this.audioLessonsService.createGroup(dto.name);
  }

  @Delete('groups/options')
  async deleteGroup(@Body() dto: CreateAudioGroupDto) {
    return this.audioLessonsService.deleteGroup(dto.name);
  }

  @Get(':slug')
  async getOne(@Param('slug') slug: string) {
    return this.audioLessonsService.getAdmin(slug);
  }

  @Get(':slug/preview-url')
  async getPreviewUrl(@Param('slug') slug: string) {
    return this.audioLessonsService.getAdminPreviewUrl(slug);
  }

  @Patch('bulk/status')
  async bulkUpdateStatus(
    @Body() dto: BulkUpdateAudioLessonStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.audioLessonsService.bulkUpdateStatus(
      dto,
      this.getAdminId(request),
    );
  }

  @Delete('bulk')
  async bulkDelete(@Body() dto: BulkDeleteAudioLessonsDto) {
    return this.audioLessonsService.bulkDelete(dto.slugs);
  }

  @Patch(':slug')
  @UseInterceptors(audioUploadInterceptor)
  async update(
    @Param('slug') slug: string,
    @Body() dto: UpdateAudioLessonDto,
    @UploadedFile() audio: UploadedAudioFile | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.audioLessonsService.update(
      slug,
      dto,
      audio,
      this.getAdminId(request),
    );
  }

  @Patch(':slug/status')
  async updateStatus(
    @Param('slug') slug: string,
    @Body() dto: UpdateAudioLessonStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.audioLessonsService.updateStatus(
      slug,
      dto,
      this.getAdminId(request),
    );
  }

  @Delete(':slug')
  async delete(@Param('slug') slug: string) {
    return this.audioLessonsService.delete(slug);
  }

  private getAdminId(request: AuthenticatedRequest): string {
    const id = request.user?.id ?? request.user?.sub;
    if (!id) throw new UnauthorizedException('Authenticated admin not found.');
    return id;
  }
}
