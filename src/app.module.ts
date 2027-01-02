import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TtsModule } from './tts/tts.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { PresenceModule } from './presence/presence.module';
import { ChatModule } from './chat/chat.module';
import { UserBlocksModule } from './user-blocks/user-blocks.module';
import { FilesModule } from './files/files.module';
import { CoursesModule } from './module-2/courses/courses.module';
import { SyllabusModule } from './module-2/syllabus/syllabus.module';
import { LessonsModule } from './module-2/lessons/lessons.module';
import { QuizzesModule } from './module-2/quizzes/quizzes.module';
import { FinalExamModule } from './module-2/final-exam/final-exam.module';
import { CertificatesModule } from './module-2/certificates/certificates.module';
import { WebinarModule } from './webinar/webinar.module';
import { ScoringModule } from './module-2/scoring/scoring.module';
import { DailyChallengesModule } from './module-2/daily-challenges/daily-challenges.module';
import { FirebaseModule } from './firebase/firebase.module';
import { NotificationsModule } from './notifications/notifications.module';
import { InfluencerHubModule } from './influencer-hub/influencer-hub.module';
import { ScheduleModule } from '@nestjs/schedule';
import { ProgressModule } from './module-2/progress/progress.module';
import { SurvivalItalianModule } from './module-2/survival-italian/survival-italian.module';
import { SkillBuilderModule } from './module-2/skill-builder/skill-builder.module';
import { ImportantVerbsModule } from './module-2/important-verbs/important-verbs.module';
import { DevicesModule } from './devices/devices.module';
import { CourseCommerceModule } from './module-2/course-commerce/course-commerce.module';
import { AiTutorModule } from './ai-tutor/ai-tutor.module';
import { LeaderboardModule } from './module-2/leaderboard/leaderboard.module';
import { PackageStoreModule } from './package-store/package-store.module';
import { CallsModule } from './calls/calls.module';
import { UserSettingsModule } from './user_settings/user-settings.module';
import { LearningActivityModule } from './module-2/learning-activity/learning-activity.module';
import { RevenueAnalyticsModule } from './revenue-analytics/revenue-analytics.module';
import { AdminDashboardModule } from './admin-dashboard/admin-dashboard.module';
import { CvTemplatesModule } from './cv-templates/cv-templates.module';
import { CvGenerationsModule } from './cv-generations/cv-generations.module';
import { CvAssistantModule } from './cv-assistant/cv-assistant.module';
import { GooglePlayBillingModule } from './billing/google-play/google-play-billing.module';
import { GooglePlayRtdnModule } from './billing/google-play-rtdn/google-play-rtdn.module';
import { GooglePlayReconciliationModule } from './billing/google-play-reconciliation/google-play-reconciliation.module';
import { AppStoreNotificationsModule } from './billing/app-store/app-store-notifications.module';
import { HomeModule } from './home/home.module';
import { ContactModule } from './contact/contact.module';
import { ModerationModule } from './moderation/moderation.module';
import { UserReportsModule } from './user-reports/user-reports.module';
import { AiContentReportsModule } from './ai-content-reports/ai-content-reports.module';
import { AccountDeletionModule } from './account-deletion/account-deletion.module';
import { ResumeStudioModule } from './resume-studio/resume-studio.module';
import { AppUpdateModule } from './app-update/app-update.module';
import { CourseDeviceAccessModule } from './course-device-access/course-device-access.module';
import { AiConsentModule } from './ai-consent/ai-consent.module';
import { RewardedAdsModule } from './rewarded-ads/rewarded-ads.module';
import { ProEntitlementsModule } from './pro-entitlements/pro-entitlements.module';
import { ClientRuntimeConfigModule } from './client-runtime-config/client-runtime-config.module';
import { AudioManagementModule } from './audio-management/audio-management.module';
import { PlayLearnModule } from './play-learn/play-learn.module';
import { CilsExamModule } from './cils-exam/cils-exam.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),

    ScheduleModule.forRoot(),

    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        // Schema changes are migration-owned in production. Synchronization
        // must never attempt to create constraints before data repair runs.
        const isProduction =
          configService.get<string>('NODE_ENV') === 'production';
        const runMigrations =
          configService.get<string>('TYPEORM_RUN_MIGRATIONS') === 'true';
        return {
          type: 'postgres' as const,
          host: configService.get<string>('DB_HOST'),
          port: Number(configService.get<string>('DB_PORT') ?? 5432),
          username: configService.get<string>('DB_USER'),
          password: configService.get<string>('DB_PASSWORD'),
          database: configService.get<string>('DB_NAME'),
          autoLoadEntities: true,
          synchronize:
            !isProduction &&
            configService.get<string>('TYPEORM_SYNC') === 'true',
          migrations: [__dirname + '/database/migrations/*.js'],
          // Production deployments must not implicitly execute every pending
          // migration. Run audited migrations as an explicit release step.
          migrationsRun: runMigrations,
        };
      },
    }),
    ContactModule,
    UsersModule,
    AuthModule,
    PresenceModule,
    ChatModule,
    UserBlocksModule,
    FilesModule,
    CoursesModule,
    SyllabusModule,
    LessonsModule,
    QuizzesModule,
    FinalExamModule,
    CertificatesModule,
    WebinarModule,
    ModerationModule,
    CvTemplatesModule,
    CvGenerationsModule,
    CvAssistantModule,
    UserReportsModule,
    ScoringModule,
    DailyChallengesModule,
    FirebaseModule,
    NotificationsModule,
    InfluencerHubModule,
    ProgressModule,
    SurvivalItalianModule,
    SkillBuilderModule,
    ImportantVerbsModule,
    DevicesModule,
    CourseCommerceModule,
    AiTutorModule,
    AiContentReportsModule,
    LeaderboardModule,
    PackageStoreModule,
    CallsModule,
    TtsModule,
    UserSettingsModule,
    LearningActivityModule,
    RevenueAnalyticsModule,
    AdminDashboardModule,
    GooglePlayBillingModule,
    GooglePlayRtdnModule,
    AccountDeletionModule,
    GooglePlayReconciliationModule,
    AppStoreNotificationsModule,
    HomeModule,
    ResumeStudioModule,
    AppUpdateModule,
    CourseDeviceAccessModule,
    AiConsentModule,
    RewardedAdsModule,
    ProEntitlementsModule,
    ClientRuntimeConfigModule,
    AudioManagementModule,
    PlayLearnModule,
    CilsExamModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
