import { Module } from '@nestjs/common';
import { ClientRuntimeConfigController } from './client-runtime-config.controller';
import { ClientRuntimeConfigService } from './client-runtime-config.service';

@Module({
  controllers: [ClientRuntimeConfigController],
  providers: [ClientRuntimeConfigService],
})
export class ClientRuntimeConfigModule {}
