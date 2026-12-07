import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { IosBlackScreenDiagnosticBatchDto } from './dto/client-runtime-config.dto';

interface RateLimitState {
  count: number;
  windowStartedAt: number;
}

@Injectable()
export class ClientRuntimeConfigService {
  private readonly logger = new Logger(ClientRuntimeConfigService.name);
  private readonly diagnosticRateLimits = new Map<string, RateLimitState>();

  constructor(private readonly config: ConfigService) {}

  getIosConfiguration(userId: string, build: number) {
    return {
      schemaVersion: 1,
      platform: 'ios',
      build,
      appAttachEnabled: this.isEnabledForTarget(
        'IOS_APP_ATTACH',
        userId,
        build,
      ),
      blackScreenDiagnosticsEnabled: this.isEnabledForTarget(
        'IOS_BLACK_SCREEN_DIAGNOSTICS',
        userId,
        build,
        true,
      ),
      refreshAfterSeconds: 300,
    };
  }

  recordIosDiagnostics(
    userId: string,
    dto: IosBlackScreenDiagnosticBatchDto,
  ) {
    const build = Number(dto.build);
    if (
      !this.isEnabledForTarget(
        'IOS_BLACK_SCREEN_DIAGNOSTICS',
        userId,
        build,
        true,
      )
    ) {
      return { accepted: 0 };
    }

    const allowedCount = this.takeRateLimitAllowance(userId, dto.events.length);
    const userReference = createHash('sha256')
      .update(userId)
      .digest('hex')
      .slice(0, 16);

    for (const event of dto.events.slice(0, allowedCount)) {
      this.logger.log(
        JSON.stringify({
          type: 'ios_black_screen_diagnostic',
          schemaVersion: 1,
          userReference,
          sessionId: dto.sessionId,
          sequence: event.sequence,
          build,
          occurredAt: event.occurredAt,
          receivedAt: new Date().toISOString(),
          source: this.safeText(event.source, 40),
          event: this.safeText(event.event, 80),
          status: this.safeText(event.status, 24),
          attributes: this.sanitizeAttributes(event.attributes),
        }),
      );
    }

    return { accepted: allowedCount };
  }

  private isEnabledForTarget(
    prefix: string,
    userId: string,
    build: number,
    honorExpiration = false,
  ): boolean {
    if (this.boolean(`${prefix}_ENABLED`) !== true) return false;
    if (!Number.isInteger(build) || build < 0) return false;

    const minBuild = this.optionalInteger(`${prefix}_MIN_BUILD`);
    const maxBuild = this.optionalInteger(`${prefix}_MAX_BUILD`);
    if (minBuild === null || maxBuild === null) return false;
    if (minBuild !== undefined && maxBuild !== undefined && minBuild > maxBuild) {
      return false;
    }
    if (minBuild !== undefined && build < minBuild) return false;
    if (maxBuild !== undefined && build > maxBuild) return false;

    if (honorExpiration) {
      const expiration = this.config
        .get<string>(`${prefix}_EXPIRES_AT`)
        ?.trim();
      if (expiration) {
        const expirationTime = Date.parse(expiration);
        if (!Number.isFinite(expirationTime) || expirationTime <= Date.now()) {
          return false;
        }
      }
    }

    const allowlist = new Set(
      (this.config.get<string>(`${prefix}_USER_ALLOWLIST`) ?? '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean),
    );
    const rolloutText = this.config
      .get<string>(`${prefix}_ROLLOUT_PERCENT`)
      ?.trim();
    const hasTargeting = allowlist.size > 0 || Boolean(rolloutText);
    if (!hasTargeting) return true;
    if (allowlist.has(userId)) return true;
    if (!rolloutText) return false;

    const rollout = Number(rolloutText);
    if (!Number.isFinite(rollout) || rollout < 0 || rollout > 100) {
      return false;
    }
    if (rollout <= 0) return false;
    if (rollout >= 100) return true;

    const bucket =
      Number.parseInt(
        createHash('sha256').update(userId).digest('hex').slice(0, 8),
        16,
      ) % 10_000;
    return bucket < rollout * 100;
  }

  private boolean(key: string): boolean | null {
    const value = this.config.get<string>(key)?.trim().toLowerCase();
    if (value === 'true') return true;
    if (value === undefined || value === '' || value === 'false') return false;
    return null;
  }

  private optionalInteger(key: string): number | undefined | null {
    const value = this.config.get<string>(key)?.trim();
    if (!value) return undefined;
    if (!/^\d{1,10}$/.test(value)) return null;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }

  private takeRateLimitAllowance(userId: string, requested: number): number {
    const now = Date.now();
    const windowMs = 60_000;
    const maximumEvents = 60;
    let state = this.diagnosticRateLimits.get(userId);
    if (!state || now - state.windowStartedAt >= windowMs) {
      state = { count: 0, windowStartedAt: now };
      this.diagnosticRateLimits.set(userId, state);
    }

    const allowed = Math.max(
      0,
      Math.min(requested, maximumEvents - state.count),
    );
    state.count += allowed;

    if (this.diagnosticRateLimits.size > 2_000) {
      for (const [key, candidate] of this.diagnosticRateLimits) {
        if (now - candidate.windowStartedAt >= windowMs) {
          this.diagnosticRateLimits.delete(key);
        }
      }
      while (this.diagnosticRateLimits.size > 2_000) {
        const oldestKey = this.diagnosticRateLimits.keys().next().value as
          | string
          | undefined;
        if (oldestKey === undefined) break;
        this.diagnosticRateLimits.delete(oldestKey);
      }
    }
    return allowed;
  }

  private sanitizeAttributes(
    attributes: Record<string, unknown> | undefined,
  ): Record<string, string | number | boolean | null> {
    if (!attributes) return {};
    const result: Record<string, string | number | boolean | null> = {};
    const blockedKey =
      /(auth|cookie|email|header|password|phone|secret|token|url)/i;

    for (const [key, value] of Object.entries(attributes).slice(0, 12)) {
      if (!/^[A-Za-z0-9_]{1,40}$/.test(key) || blockedKey.test(key)) continue;
      if (typeof value === 'string') {
        result[key] = this.safeText(value, 160);
      } else if (
        typeof value === 'number' &&
        Number.isFinite(value)
      ) {
        result[key] = value;
      } else if (typeof value === 'boolean' || value === null) {
        result[key] = value;
      }
    }
    return result;
  }

  private safeText(value: string, maximumLength: number): string {
    return value.replace(/[\r\n\t]/g, ' ').slice(0, maximumLength);
  }
}
