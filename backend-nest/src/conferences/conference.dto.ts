import { intField, textField, timestampField } from '../common/request-validation.js';

class ConferenceFields {
  static readonly fields = [
    'title', 'description', 'location', 'venue', 'startDate', 'endDate',
    'status', 'maxAttendees', 'organizerName', 'website',
  ];

  @textField('required', true) title!: string;
  @textField('nullable') description?: string | null;
  @textField('nullable') location?: string | null;
  @textField('nullable') venue?: string | null;
  @timestampField() startDate!: string;
  @timestampField('startDate') endDate!: string;
  @intField('nullable') maxAttendees?: number | null;
  @textField('nullable') organizerName?: string | null;
  @textField('nullable') website?: string | null;
}

export class CreateConferenceDto extends ConferenceFields {
  @textField('omittable', true) status?: string;
}

export class ReplaceConferenceDto extends ConferenceFields {
  @textField('required', true) status!: string;
}
