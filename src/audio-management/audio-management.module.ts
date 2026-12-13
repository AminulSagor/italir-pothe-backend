import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { FilesModule } from '../files/files.module';
import {
  AdminAudioLessonsController,
  PublicAudioLessonsController,
} from './audio-lessons.controller';
import { AudioGroup } from './entities/audio-group.entity';
import { AudioLesson } from './entities/audio-lesson.entity';
import { AudioLessonsService } from './services/audio-lessons.service';
import { AudioProcessingService } from './services/audio-processing.service';

@Module({
  imports: [TypeOrmModule.forFeature([AudioLesson, AudioGroup]), FilesModule],
  controllers: [PublicAudioLessonsController, AdminAudioLessonsController],
  providers: [AudioLessonsService, AudioProcessingService],
  exports: [AudioLessonsService],
})
export class AudioManagementModule {}
