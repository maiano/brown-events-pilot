import { ApiProperty, ApiPropertyOptional, ApiSchema } from '@nestjs/swagger';
import { intField, textField, timestampField } from '../common/request-validation.js';
import { inputTimestamp, nonblank, nullable, positiveInt, text } from '../openapi/response-schemas.js';

@ApiSchema({ description: 'Session write fields.' })
export class SessionDto {
  static readonly fields = ['title', 'description', 'startTime', 'endTime', 'capacity', 'speakerId', 'roomId'];

  @ApiProperty(nonblank)
  @textField('required', true) title!: string;
  @ApiPropertyOptional(nullable(text))
  @textField('nullable') description?: string | null;
  @ApiProperty(inputTimestamp)
  @timestampField() startTime!: string;
  @ApiProperty({ ...inputTimestamp, description: inputTimestamp.description + ' Must be at or after startTime after normalization.' })
  @timestampField('startTime') endTime!: string;
  @ApiProperty(positiveInt)
  @intField('required') capacity!: number;
  @ApiPropertyOptional({ ...nullable(positiveInt), description: 'Existing speaker ID or null.' })
  @intField('nullable') speakerId?: number | null;
  @ApiPropertyOptional({ ...nullable(positiveInt), description: 'Existing room ID or null.' })
  @intField('nullable') roomId?: number | null;
}
