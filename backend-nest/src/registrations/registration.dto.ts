import { ApiProperty, ApiPropertyOptional, ApiSchema } from '@nestjs/swagger';
import { emailField, ignoredField, textField } from '../common/request-validation.js';
import { email, nonblank } from '../openapi/response-schemas.js';

const compatibilityExtra = { anyOf: [{}], description: 'Accepted in any JSON type for frontend compatibility and discarded without persistence.' };

@ApiSchema({ description: 'Conference registration fields.' })
export class RegistrationDto {
  static readonly fields = ['firstName', 'lastName', 'email', 'phone', 'company', 'dietaryRequirements', 'sessionId'];

  @ApiProperty(nonblank)
  @textField('required', true) firstName!: string;
  @ApiProperty(nonblank)
  @textField('required', true) lastName!: string;
  @ApiProperty(email)
  @emailField('required') email!: string;
  @ApiPropertyOptional(compatibilityExtra)
  @ignoredField() phone?: unknown;
  @ApiPropertyOptional(compatibilityExtra)
  @ignoredField() company?: unknown;
  @ApiPropertyOptional(compatibilityExtra)
  @ignoredField() dietaryRequirements?: unknown;
  @ApiPropertyOptional({ ...compatibilityExtra, description: compatibilityExtra.description + ' Does not create a session registration relationship.' })
  @ignoredField() sessionId?: unknown;
}
