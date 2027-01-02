import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { File } from '../files/entities/file.entity';
import { MediaAsset } from '../files/entities/media-asset.entity';
import { FilesModule } from '../files/files.module';
import { AdminCilsQuestionsController } from './controllers/admin-cils-questions.controller';
import { CilsQuestionSet } from './entities/cils-question-set.entity';
import { CilsMediaService } from './services/cils-media.service';
import { CilsQuestionSetsService } from './services/cils-question-sets.service';

@Module({
  imports: [
    FilesModule,
    TypeOrmModule.forFeature([CilsQuestionSet, File, MediaAsset]),
  ],
  controllers: [AdminCilsQuestionsController],
  providers: [CilsMediaService, CilsQuestionSetsService],
})
export class CilsExamModule {}
