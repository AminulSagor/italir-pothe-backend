import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'node:child_process';
import { promises as fileSystem } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface UploadedAudioFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

export interface ProcessedAudio {
  localPath: string;
  originalName: string;
  mimeType: 'audio/mpeg';
  sizeBytes: number;
  durationSeconds: number;
  cleanup: () => Promise<void>;
}

@Injectable()
export class AudioProcessingService {
  private readonly logger = new Logger(AudioProcessingService.name);
  private readonly ffmpegPath: string;
  private readonly ffprobePath: string;
  private readonly bitrateKbps: number;
  private readonly timeoutMs: number;

  constructor(private readonly configService: ConfigService) {
    this.ffmpegPath =
      this.configService.get<string>('FFMPEG_PATH')?.trim() || 'ffmpeg';
    this.ffprobePath =
      this.configService.get<string>('FFPROBE_PATH')?.trim() || 'ffprobe';
    this.bitrateKbps = this.getPositiveInteger(
      'AUDIO_MANAGEMENT_BITRATE_KBPS',
      96,
    );
    this.timeoutMs = this.getPositiveInteger(
      'AUDIO_MANAGEMENT_PROCESSING_TIMEOUT_MS',
      120_000,
    );
  }

  async process(file: UploadedAudioFile): Promise<ProcessedAudio> {
    this.assertSupported(file);

    const workingDirectory = await fileSystem.mkdtemp(
      join(tmpdir(), 'italir-pothe-audio-'),
    );
    const inputExtension = this.safeInputExtension(file.originalname);
    const inputPath = join(workingDirectory, `input${inputExtension}`);
    const outputPath = join(workingDirectory, 'output.mp3');

    try {
      await fileSystem.writeFile(inputPath, file.buffer);
      await execFileAsync(
        this.ffmpegPath,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-y',
          '-i',
          inputPath,
          '-vn',
          '-map_metadata',
          '-1',
          '-ac',
          '1',
          '-codec:a',
          'libmp3lame',
          '-b:a',
          `${this.bitrateKbps}k`,
          outputPath,
        ],
        { timeout: this.timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      );

      const durationSeconds = await this.readDuration(outputPath);
      const stats = await fileSystem.stat(outputPath);

      if (!stats.size || durationSeconds <= 0) {
        throw new Error('Processed audio is empty or has no duration.');
      }

      return {
        localPath: outputPath,
        originalName: this.toMp3FileName(file.originalname),
        mimeType: 'audio/mpeg',
        sizeBytes: stats.size,
        durationSeconds,
        cleanup: () =>
          fileSystem.rm(workingDirectory, { recursive: true, force: true }),
      };
    } catch (error) {
      await fileSystem.rm(workingDirectory, { recursive: true, force: true });
      this.logger.error(
        `Audio processing failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      throw new BadRequestException(
        'The audio could not be processed. Upload a valid MP3, M4A, or WAV file.',
      );
    }
  }

  private async readDuration(filePath: string): Promise<number> {
    try {
      const { stdout } = await execFileAsync(
        this.ffprobePath,
        [
          '-v',
          'error',
          '-show_entries',
          'format=duration',
          '-of',
          'default=noprint_wrappers=1:nokey=1',
          filePath,
        ],
        { timeout: 15_000, maxBuffer: 1024 * 1024 },
      );
      const duration = Number.parseFloat(stdout.trim());
      if (!Number.isFinite(duration) || duration <= 0) {
        throw new Error('Invalid duration');
      }
      return Math.max(1, Math.round(duration));
    } catch {
      throw new InternalServerErrorException(
        'The processed audio duration could not be read.',
      );
    }
  }

  private assertSupported(file: UploadedAudioFile): void {
    const supportedMimeTypes = new Set([
      'audio/mpeg',
      'audio/mp3',
      'audio/mp4',
      'audio/m4a',
      'audio/x-m4a',
      'audio/wav',
      'audio/x-wav',
      'audio/wave',
    ]);

    if (!file.buffer?.length || !supportedMimeTypes.has(file.mimetype)) {
      throw new BadRequestException(
        'Upload a valid MP3, M4A, or WAV audio file.',
      );
    }
  }

  private safeInputExtension(fileName: string): string {
    const extension = extname(fileName).toLowerCase();
    return /^\.(mp3|m4a|mp4|wav)$/.test(extension) ? extension : '.audio';
  }

  private toMp3FileName(fileName: string): string {
    const baseName = fileName.replace(/\.[^.]+$/, '').trim() || 'audio';
    return `${baseName.slice(0, 240)}.mp3`;
  }

  private getPositiveInteger(name: string, fallback: number): number {
    const value = this.configService.get<string>(name)?.trim();
    if (!value) return fallback;
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      throw new InternalServerErrorException(
        `${name} must be a positive integer.`,
      );
    }
    return parsed;
  }
}
