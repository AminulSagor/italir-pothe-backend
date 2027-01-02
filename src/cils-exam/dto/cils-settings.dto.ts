import { IsInt, Max, Min } from 'class-validator';

export class UpdateCilsSettingsDto {
  @IsInt()
  @Min(1)
  @Max(1440)
  resultDelayMinutes: number;
}
