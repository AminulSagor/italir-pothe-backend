import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { File } from '../files/entities/file.entity';
import { MediaAsset } from '../files/entities/media-asset.entity';
import { FilesModule } from '../files/files.module';
import { AdminPlayLearnController } from './controllers/admin-play-learn.controller';
import { PlayLearnMilestone } from './entities/play-learn-milestone.entity';
import { PlayLearnQuestion } from './entities/play-learn-question.entity';
import { PlayLearnRegion } from './entities/play-learn-region.entity';
import { PlayLearnSkillTrail } from './entities/play-learn-skill-trail.entity';
import { PlayLearnMapService } from './services/play-learn-map.service';
import { PlayLearnMediaService } from './services/play-learn-media.service';
import { PlayLearnQuestionsService } from './services/play-learn-questions.service';
import { PlayLearnTrailsService } from './services/play-learn-trails.service';

@Module({
  imports: [
    FilesModule,
    TypeOrmModule.forFeature([
      File,
      MediaAsset,
      PlayLearnMilestone,
      PlayLearnQuestion,
      PlayLearnRegion,
      PlayLearnSkillTrail,
    ]),
  ],
  controllers: [AdminPlayLearnController],
  providers: [
    PlayLearnMapService,
    PlayLearnMediaService,
    PlayLearnQuestionsService,
    PlayLearnTrailsService,
  ],
})
export class PlayLearnModule {}
