import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AiConsentModule } from '../ai-consent/ai-consent.module';
import { GeminiLiveService } from '../ai-tutor/gemini-live.service';
import { File } from '../files/entities/file.entity';
import { MediaAsset } from '../files/entities/media-asset.entity';
import { FilesModule } from '../files/files.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AdminCilsQuestionsController } from './controllers/admin-cils-questions.controller';
import { AdminCilsSettingsController } from './controllers/admin-cils-settings.controller';
import { CilsExamsController } from './controllers/cils-exams.controller';
import { CilsExamPart } from './entities/cils-exam-part.entity';
import { CilsExam } from './entities/cils-exam.entity';
import { CilsQuestionSet } from './entities/cils-question-set.entity';
import { CilsSettings } from './entities/cils-settings.entity';
import { CilsExamPaperService } from './services/cils-exam-paper.service';
import { CilsExamsService } from './services/cils-exams.service';
import { CilsGradingService } from './services/cils-grading.service';
import { CilsMarkingService } from './services/cils-marking.service';
import { CilsMediaService } from './services/cils-media.service';
import { CilsQuestionSetsService } from './services/cils-question-sets.service';
import { CilsResultsService } from './services/cils-results.service';
import { CilsSettingsService } from './services/cils-settings.service';
import { CilsSpeakingService } from './services/cils-speaking.service';

@Module({
  imports: [
    AiConsentModule,
    FilesModule,
    NotificationsModule,
    TypeOrmModule.forFeature([
      CilsExam,
      CilsExamPart,
      CilsQuestionSet,
      CilsSettings,
      File,
      MediaAsset,
    ]),
  ],
  controllers: [
    AdminCilsQuestionsController,
    AdminCilsSettingsController,
    CilsExamsController,
  ],
  providers: [
    CilsExamPaperService,
    CilsExamsService,
    CilsGradingService,
    CilsMarkingService,
    CilsMediaService,
    CilsQuestionSetsService,
    CilsResultsService,
    CilsSettingsService,
    CilsSpeakingService,
    GeminiLiveService,
  ],
})
export class CilsExamModule {}
