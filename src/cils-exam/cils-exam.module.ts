import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AiConsentModule } from '../ai-consent/ai-consent.module';
import { GeminiLiveService } from '../ai-tutor/gemini-live.service';
import { File } from '../files/entities/file.entity';
import { MediaAsset } from '../files/entities/media-asset.entity';
import { FilesModule } from '../files/files.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PackageStoreModule } from '../package-store/package-store.module';
import { AdminCilsCreditsController } from './controllers/admin-cils-credits.controller';
import { AdminCilsQuestionsController } from './controllers/admin-cils-questions.controller';
import { AdminCilsSettingsController } from './controllers/admin-cils-settings.controller';
import { AdminCilsSubmissionsController } from './controllers/admin-cils-submissions.controller';
import { CilsCreditsController } from './controllers/cils-credits.controller';
import { CilsExamsController } from './controllers/cils-exams.controller';
import { CilsCreditGrant } from './entities/cils-credit-grant.entity';
import { CilsCreditPack } from './entities/cils-credit-pack.entity';
import { CilsExamPart } from './entities/cils-exam-part.entity';
import { CilsExam } from './entities/cils-exam.entity';
import { CilsQuestionSet } from './entities/cils-question-set.entity';
import { CilsSettings } from './entities/cils-settings.entity';
import { CilsAccessService } from './services/cils-access.service';
import { CilsExamPaperService } from './services/cils-exam-paper.service';
import { CilsExamsService } from './services/cils-exams.service';
import { CilsGradingService } from './services/cils-grading.service';
import { CilsMarkingService } from './services/cils-marking.service';
import { CilsMediaService } from './services/cils-media.service';
import { CilsPricingService } from './services/cils-pricing.service';
import { CilsPurchasesService } from './services/cils-purchases.service';
import { CilsQuestionSetsService } from './services/cils-question-sets.service';
import { CilsResultsService } from './services/cils-results.service';
import { CilsSettingsService } from './services/cils-settings.service';
import { CilsSpeakingService } from './services/cils-speaking.service';
import { CilsSubmissionsService } from './services/cils-submissions.service';

@Module({
  imports: [
    AiConsentModule,
    FilesModule,
    NotificationsModule,
    PackageStoreModule,
    TypeOrmModule.forFeature([
      CilsCreditGrant,
      CilsCreditPack,
      CilsExam,
      CilsExamPart,
      CilsQuestionSet,
      CilsSettings,
      File,
      MediaAsset,
    ]),
  ],
  controllers: [
    AdminCilsCreditsController,
    AdminCilsQuestionsController,
    AdminCilsSettingsController,
    AdminCilsSubmissionsController,
    CilsCreditsController,
    CilsExamsController,
  ],
  providers: [
    CilsAccessService,
    CilsExamPaperService,
    CilsExamsService,
    CilsGradingService,
    CilsMarkingService,
    CilsMediaService,
    CilsPricingService,
    CilsPurchasesService,
    CilsQuestionSetsService,
    CilsResultsService,
    CilsSettingsService,
    CilsSpeakingService,
    CilsSubmissionsService,
    GeminiLiveService,
  ],
})
export class CilsExamModule {}
