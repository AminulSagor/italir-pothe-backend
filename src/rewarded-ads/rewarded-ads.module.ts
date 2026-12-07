import { GooglePlaySubscriptionsModule } from 'src/billing/google-play-subscriptions/google-play-subscriptions.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CoursePurchaseOrder } from 'src/module-2/course-commerce/entities/course-purchase-order.entity';
import { UserStoreWallet } from 'src/package-store/entities/user-store-wallet.entity';
import { User } from 'src/users/entities/user.entity';
import { RewardedAdsController } from './controllers/rewarded-ads.controller';
import { FreeVideoEntitlement } from './entities/free-video-entitlement.entity';
import { RewardedAdSession } from './entities/rewarded-ad-session.entity';
import { RewardedUserState } from './entities/rewarded-user-state.entity';
import { RewardedAdsService } from './services/rewarded-ads.service';
import { ProEntitlementsModule } from 'src/pro-entitlements/pro-entitlements.module';
import { AppStoreCoreModule } from 'src/billing/app-store/app-store-core.module';

@Module({
  imports: [
    GooglePlaySubscriptionsModule,
    AppStoreCoreModule,
    ProEntitlementsModule,
    TypeOrmModule.forFeature([
      RewardedAdSession,
      FreeVideoEntitlement,
      RewardedUserState,
      CoursePurchaseOrder,
      UserStoreWallet,
      User,
    ]),
  ],
  controllers: [RewardedAdsController],
  providers: [RewardedAdsService],
  exports: [RewardedAdsService],
})
export class RewardedAdsModule {}
