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
import { PLAY_LEARN_QUESTION_TYPES } from '../constants/play-learn-question-types.constant';
import type { PlayLearnQuestionContent } from '../types/play-learn.type';
import { readMediaFiles } from '../utils/play-learn-question-content.util';

interface QuestionWithMedia {
  type: string;
  content: PlayLearnQuestionContent;
}

const PURPOSES = {
  audio: FilePurpose.PLAY_LEARN_AUDIO,
  image: FilePurpose.PLAY_LEARN_IMAGE,
} as const;

/** Audio and pictures attached to questions. */
@Injectable()
export class PlayLearnMediaService {
  constructor(
    @InjectRepository(File)
    private readonly fileRepository: Repository<File>,
    @InjectRepository(MediaAsset)
    private readonly mediaAssetRepository: Repository<MediaAsset>,
    private readonly filesService: FilesService,
  ) {}

  /** Every attached file must be uploaded for Play & Learn and still exist. */
  async assertUsable(questions: QuestionWithMedia[]): Promise<void> {
    const used = questions.flatMap((question) => this.readFiles(question));
    if (!used.length) return;

    const files = await this.fileRepository.findBy({
      id: In([...new Set(used.map((item) => item.fileId))]),
      uploadStatus: FileUploadStatus.UPLOADED,
    });
    const purposes = new Map(
      files.map((file) => [file.id.toLowerCase(), file.filePurpose]),
    );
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

  readFileIds(question: QuestionWithMedia): string[] {
    return this.readFiles(question).map((item) => item.fileId);
  }

  /** Links to open the files. A file that is gone is left out. */
  async getLinks(questions: QuestionWithMedia[]) {
    const fileIds = [
      ...new Set(questions.flatMap((question) => this.readFileIds(question))),
    ];
    if (!fileIds.length) return [];

    const [files, assets] = await Promise.all([
      this.fileRepository.findBy({
        id: In(fileIds),
        uploadStatus: FileUploadStatus.UPLOADED,
      }),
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

  private readFiles(question: QuestionWithMedia) {
    return readMediaFiles(
      PLAY_LEARN_QUESTION_TYPES[question.type].fields,
      question.content,
    );
  }
}
