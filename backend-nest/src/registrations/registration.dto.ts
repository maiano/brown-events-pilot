import { emailField, ignoredField, textField } from '../common/request-validation.js';

export class RegistrationDto {
  static readonly fields = ['firstName', 'lastName', 'email', 'phone', 'company', 'dietaryRequirements', 'sessionId'];

  @textField('required', true) firstName!: string;
  @textField('required', true) lastName!: string;
  @emailField('required') email!: string;
  @ignoredField() phone?: unknown;
  @ignoredField() company?: unknown;
  @ignoredField() dietaryRequirements?: unknown;
  @ignoredField() sessionId?: unknown;
}
