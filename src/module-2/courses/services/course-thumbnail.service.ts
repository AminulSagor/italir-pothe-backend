import { BadRequestException, Injectable, Logger } from '@nestjs/common';

import {
  FilePurpose,
  FileUploadStatus,
} from 'src/files/entities/file.entity';
import { FilesService } from 'src/files/services/files.service';
import { Course } from '../entities/course.entity';

@Injectable()
export class CourseThumbnailService {
  private readonly logger = new Logger(CourseThumbnailService.name);

  constructor(private readonly filesService: FilesService) {}

  /** A missing or broken image must never stop the course from loading. */
  async getUrl(
    course: Pick<Course, 'id' | 'thumbnailFileId'>,
  ): Promise<string | null> {
    if (!course.thumbnailFileId) {
      return null;
    }

    try {
      const { signedReadUrl } = await this.filesService.createSignedReadUrl(
        course.thumbnailFileId,
      );

      return signedReadUrl;
    } catch (error) {
      this.logger.warn(
        `Thumbnail of course ${course.id} is unavailable: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );

      return null;
    }
  }

  async getUrlMap(courses: Course[]): Promise<Map<string, string | null>> {
    const entries = await Promise.all(
      courses.map(
        async (course) => [course.id, await this.getUrl(course)] as const,
      ),
    );

    return new Map(entries);
  }

  async assertUsable(fileId: string): Promise<void> {
    const file = await this.filesService.findActiveFileById(fileId);

    if (
      file.filePurpose !== FilePurpose.COURSE_COVER ||
      file.uploadStatus !== FileUploadStatus.UPLOADED
    ) {
      throw new BadRequestException(
        'The course thumbnail must be an uploaded course cover image.',
      );
    }
  }
}
