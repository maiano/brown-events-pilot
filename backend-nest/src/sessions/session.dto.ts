import { intField, textField, timestampField } from '../common/request-validation.js';

export class SessionDto {
  static readonly fields = ['title', 'description', 'startTime', 'endTime', 'capacity', 'speakerId', 'roomId'];

  @textField('required', true) title!: string;
  @textField('nullable') description?: string | null;
  @timestampField() startTime!: string;
  @timestampField('startTime') endTime!: string;
  @intField('required') capacity!: number;
  @intField('nullable') speakerId?: number | null;
  @intField('nullable') roomId?: number | null;
}
