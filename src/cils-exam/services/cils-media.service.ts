import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import {
  File,
  FilePurpose,
  FileUploadStatus,
} from '../../files/entities/file.entity';
import { MediaAsset } from '../../files/entities/media-asset.entity';
import { FilesService } from '../../files/services/files.service';
import { readMediaFiles } from '../../play-learn/utils/play-learn-question-content.util';
import { CILS_PART_TYPES } from '../constants/cils-part-types.constant';
import type {
  CilsPart,
  CilsSetContent,
  CilsSkill,
} from '../types/cils-exam.type';

interface SetWithMedia {
  skill: CilsSkill;
  part: CilsPart;
  content: CilsSetContent;
}

const PURPOSES = {
  audio: FilePurpose.CILS_AUDIO,
  image: FilePurpose.CILS_IMAGE,
} as const;

const readFiles = ({ skill, part, content }: SetWithMedia) =>
  readMediaFiles(CILS_PART_TYPES[skill][part].fields, content);

/** Audio and pictures attached to question sets. */
@Injectable()
export class CilsMediaService {
  constructor(
    @InjectRepository(File)
    private readonly fileRepository: Repository<File>,
    @InjectRepository(MediaAsset)
    private readonly mediaAssetRepository: Repository<MediaAsset>,
    private readonly filesService: FilesService,
  ) {}

  /** Every attached file must be uploaded for CILS and still exist. */
  async assertUsable(sets: SetWithMedia[]): Promise<void> {
    const used = sets.flatMap(readFiles);
    if (!used.length) return;

    const files = await this.findUploaded(used.map((item) => item.fileId));
    const purposes = new Map(files.map((file) => [file.id, file.filePurpose]));
    const broken = used.find(
      (item) =>
        purposes.get(item.fileId.toLowerCase()) !== PURPOSES[item.media],
    );
    if (broken) {
      throw new BadRequestException(
        `The attached ${broken.media} was not found. Upload it again.`,
      );
    }
  }

  /** Links to open the files. A file that is gone is left out. */
  async getLinks(set: SetWithMedia) {
    return this.openFiles(readFiles(set).map((item) => item.fileId));
  }

  async openFiles(fileIds: string[]) {
    if (!fileIds.length) return [];

    const [files, assets] = await Promise.all([
      this.findUploaded(fileIds),
      this.mediaAssetRepository.findBy({ fileId: In(fileIds) }),
    ]);
    return Promise.all(
      files.map(async (file) => {
        const { signedReadUrl } = await this.filesService.createSignedReadUrl(
          file.id,
        );
        return {
          fileId: file.id,
          url: signedReadUrl,
          originalName: file.originalName,
          durationSeconds:
            assets.find((asset) => asset.fileId === file.id)?.durationSeconds ??
            null,
        };
      }),
    );
  }

  private async findUploaded(fileIds: string[]): Promise<File[]> {
    return this.fileRepository.findBy({
      id: In([...new Set(fileIds)]),
      uploadStatus: FileUploadStatus.UPLOADED,
    });
  }
}
