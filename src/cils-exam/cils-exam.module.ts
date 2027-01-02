import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AiConsentModule } from '../ai-consent/ai-consent.module';
import { File } from '../files/entities/file.entity';
import { MediaAsset } from '../files/entities/media-asset.entity';
import { FilesModule } from '../files/files.module';
import { AdminCilsQuestionsController } from './controllers/admin-cils-questions.controller';
import { CilsExamsController } from './controllers/cils-exams.controller';
import { CilsExamPart } from './entities/cils-exam-part.entity';
import { CilsExam } from './entities/cils-exam.entity';
import { CilsQuestionSet } from './entities/cils-question-set.entity';
import { CilsExamPaperService } from './services/cils-exam-paper.service';
import { CilsExamsService } from './services/cils-exams.service';
import { CilsMediaService } from './services/cils-media.service';
import { CilsQuestionSetsService } from './services/cils-question-sets.service';

@Module({
  imports: [
    AiConsentModule,
    FilesModule,
    TypeOrmModule.forFeature([
      CilsExam,
      CilsExamPart,
      CilsQuestionSet,
      File,
      MediaAsset,
    ]),
  ],
  controllers: [AdminCilsQuestionsController, CilsExamsController],
  providers: [
    CilsExamPaperService,
    CilsExamsService,
    CilsMediaService,
    CilsQuestionSetsService,
  ],
})
export class CilsExamModule {}
