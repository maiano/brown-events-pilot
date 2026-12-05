import { ApiProperty, ApiPropertyOptional, ApiSchema } from '@nestjs/swagger';
import { emailField, textField } from '../common/request-validation.js';
import { email, nonblank, nullable, text } from '../openapi/response-schemas.js';

@ApiSchema({ description: 'Speaker creation fields.' })
export class SpeakerDto {
  static readonly fields = ['firstName', 'lastName', 'bio', 'email'];

  @ApiProperty(nonblank)
  @textField('required', true) firstName!: string;
  @ApiProperty(nonblank)
  @textField('required', true) lastName!: string;
  @ApiPropertyOptional(nullable(text))
  @textField('nullable') bio?: string | null;
  @ApiPropertyOptional(nullable(email))
  @emailField('nullable') email?: string | null;
}
