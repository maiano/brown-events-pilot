import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';

export function invalidPathId(): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'VALIDATION_ERROR',
    message: 'Request validation failed',
    errors: [{ field: 'id', message: 'id must be a positive signed 32-bit integer' }],
  });
}

@Injectable()
export class PathIdPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    const id = Number(value);
    if (!/^[0-9]+$/.test(value) || id < 1 || id > 2_147_483_647) {
      throw invalidPathId();
    }
    return id;
  }
}
