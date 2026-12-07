import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from 'src/common/interfaces/authenticated-request.interface';
import { ClientRuntimeConfigService } from './client-runtime-config.service';
import {
  ClientRuntimeConfigQueryDto,
  IosBlackScreenDiagnosticBatchDto,
} from './dto/client-runtime-config.dto';

@Controller('client-runtime')
@UseGuards(JwtAuthGuard)
export class ClientRuntimeConfigController {
  constructor(private readonly runtimeConfig: ClientRuntimeConfigService) {}

  @Get('config')
  getConfiguration(
    @Req() request: AuthenticatedRequest,
    @Query() query: ClientRuntimeConfigQueryDto,
    @Headers('x-ios-runtime-config-capability') capability?: string,
  ) {
    this.requireCapability(capability);
    return this.runtimeConfig.getIosConfiguration(
      this.userId(request),
      Number(query.build),
    );
  }

  @Post('diagnostics')
  recordDiagnostics(
    @Req() request: AuthenticatedRequest,
    @Body() dto: IosBlackScreenDiagnosticBatchDto,
    @Headers('x-ios-runtime-config-capability') capability?: string,
  ) {
    this.requireCapability(capability);
    return this.runtimeConfig.recordIosDiagnostics(this.userId(request), dto);
  }

  private userId(request: AuthenticatedRequest): string {
    const id = request.user?.id ?? request.user?.sub;
    if (!id) throw new UnauthorizedException('Authenticated user not found.');
    return id;
  }

  private requireCapability(capability?: string): void {
    if (capability !== 'v1') {
      throw new UnauthorizedException('Unsupported client capability.');
    }
  }
}
