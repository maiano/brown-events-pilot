import { emailField, textField } from '../common/request-validation.js';

export class SpeakerDto {
  static readonly fields = ['firstName', 'lastName', 'bio', 'email'];

  @textField('required', true) firstName!: string;
  @textField('required', true) lastName!: string;
  @textField('nullable') bio?: string | null;
  @emailField('nullable') email?: string | null;
}
