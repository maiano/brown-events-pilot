import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { intField, textField, timestampField } from '../common/request-validation.js';
import { inputTimestamp, nonblank, nullable, positiveInt, text } from '../openapi/response-schemas.js';

class ConferenceFields {
  static readonly fields = [
    'title', 'description', 'location', 'venue', 'startDate', 'endDate',
    'status', 'maxAttendees', 'organizerName', 'website',
  ];

  @ApiProperty(nonblank)
  @textField('required', true) title!: string;
  @ApiPropertyOptional(nullable(text))
  @textField('nullable') description?: string | null;
  @ApiPropertyOptional(nullable(text))
  @textField('nullable') location?: string | null;
  @ApiPropertyOptional(nullable(text))
  @textField('nullable') venue?: string | null;
  @ApiProperty(inputTimestamp)
  @timestampField() startDate!: string;
  @ApiProperty({ ...inputTimestamp, description: inputTimestamp.description + ' Must be at or after startDate after normalization.' })
  @timestampField('startDate') endDate!: string;
  @ApiPropertyOptional(nullable(positiveInt))
  @intField('nullable') maxAttendees?: number | null;
  @ApiPropertyOptional(nullable(text))
  @textField('nullable') organizerName?: string | null;
  @ApiPropertyOptional(nullable(text))
  @textField('nullable') website?: string | null;
}

export class CreateConferenceDto extends ConferenceFields {
  @ApiPropertyOptional({ ...nonblank, default: 'UPCOMING', description: 'Open nonblank status string. Omission defaults to UPCOMING. Supplied casing is preserved.' })
  @textField('omittable', true) status?: string;
}

export class ReplaceConferenceDto extends ConferenceFields {
  @ApiProperty({ ...nonblank, description: 'Required open nonblank status string. Stored in uppercase.' })
  @textField('required', true) status!: string;
}
