import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AiConsentModule } from '../ai-consent/ai-consent.module';
import { AiTutorLearnerProfile } from '../ai-tutor/entities/ai-tutor-learner-profile.entity';
import { GeminiLiveService } from '../ai-tutor/gemini-live.service';
import { PackageStoreModule } from '../package-store/package-store.module';
import { StoreOrder } from '../package-store/entities/store-order.entity';
import { StorePackage } from '../package-store/entities/store-package.entity';
import { AdminCefrCreditsController } from './controllers/admin-cefr-credits.controller';
import { AdminCefrQuestionsController } from './controllers/admin-cefr-questions.controller';
import { CefrCreditsController } from './controllers/cefr-credits.controller';
import { CefrTestsController } from './controllers/cefr-tests.controller';
import { CefrCreditGrant } from './entities/cefr-credit-grant.entity';
import { CefrCreditPack } from './entities/cefr-credit-pack.entity';
import { CefrQuestion } from './entities/cefr-question.entity';
import { CefrSettings } from './entities/cefr-settings.entity';
import { CefrSpeakingQuestion } from './entities/cefr-speaking-question.entity';
import { CefrTestAnswer } from './entities/cefr-test-answer.entity';
import { CefrTest } from './entities/cefr-test.entity';
import { CefrUserState } from './entities/cefr-user-state.entity';
import { CefrAccessService } from './services/cefr-access.service';
import { CefrPricingService } from './services/cefr-pricing.service';
import { CefrPurchasesService } from './services/cefr-purchases.service';
import { CefrQuestionBankService } from './services/cefr-question-bank.service';
import { CefrScoringService } from './services/cefr-scoring.service';
import { CefrTestService } from './services/cefr-test.service';

@Module({
  imports: [
    AiConsentModule,
    PackageStoreModule,
    TypeOrmModule.forFeature([
      AiTutorLearnerProfile,
      CefrCreditGrant,
      CefrCreditPack,
      CefrQuestion,
      CefrSettings,
      CefrSpeakingQuestion,
      CefrTest,
      CefrTestAnswer,
      CefrUserState,
      StoreOrder,
      StorePackage,
    ]),
  ],
  controllers: [
    AdminCefrCreditsController,
    AdminCefrQuestionsController,
    CefrCreditsController,
    CefrTestsController,
  ],
  providers: [
    CefrAccessService,
    CefrPricingService,
    CefrPurchasesService,
    CefrQuestionBankService,
    CefrScoringService,
    CefrTestService,
    GeminiLiveService,
  ],
  exports: [CefrAccessService],
})
export class CefrTestModule {}
