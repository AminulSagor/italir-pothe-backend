import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { File } from '../files/entities/file.entity';
import { MediaAsset } from '../files/entities/media-asset.entity';
import { FilesModule } from '../files/files.module';
import { DailyChallengesModule } from '../module-2/daily-challenges/daily-challenges.module';
import { LeaderboardModule } from '../module-2/leaderboard/leaderboard.module';
import { ScoringModule } from '../module-2/scoring/scoring.module';
import { AdminPlayLearnController } from './controllers/admin-play-learn.controller';
import { PlayLearnController } from './controllers/play-learn.controller';
import { PlayLearnAnswer } from './entities/play-learn-answer.entity';
import { PlayLearnMilestone } from './entities/play-learn-milestone.entity';
import { PlayLearnQuestion } from './entities/play-learn-question.entity';
import { PlayLearnRegion } from './entities/play-learn-region.entity';
import { PlayLearnSession } from './entities/play-learn-session.entity';
import { PlayLearnSkillTrail } from './entities/play-learn-skill-trail.entity';
import { PlayLearnSkip } from './entities/play-learn-skip.entity';
import { PlayLearnMapService } from './services/play-learn-map.service';
import { PlayLearnMediaService } from './services/play-learn-media.service';
import { PlayLearnProgressService } from './services/play-learn-progress.service';
import { PlayLearnQuestionsService } from './services/play-learn-questions.service';
import { PlayLearnSessionsService } from './services/play-learn-sessions.service';
import { PlayLearnTrailsService } from './services/play-learn-trails.service';

@Module({
  imports: [
    DailyChallengesModule,
    FilesModule,
    LeaderboardModule,
    ScoringModule,
    TypeOrmModule.forFeature([
      File,
      MediaAsset,
      PlayLearnAnswer,
      PlayLearnMilestone,
      PlayLearnQuestion,
      PlayLearnRegion,
      PlayLearnSession,
      PlayLearnSkillTrail,
      PlayLearnSkip,
    ]),
  ],
  controllers: [AdminPlayLearnController, PlayLearnController],
  providers: [
    PlayLearnMapService,
    PlayLearnMediaService,
    PlayLearnProgressService,
    PlayLearnQuestionsService,
    PlayLearnSessionsService,
    PlayLearnTrailsService,
  ],
})
export class PlayLearnModule {}
