import { BadRequestException } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';

export class UpdateTermFavoriteDto {
  @ApiProperty({ example: true })
  isFavorite!: boolean;
}

export function validateUpdateTermFavorite(input: unknown): UpdateTermFavoriteDto {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      typeof (input as Record<string, unknown>).isFavorite !== 'boolean') {
    throw new BadRequestException('isFavorite must be a boolean');
  }

  return { isFavorite: (input as UpdateTermFavoriteDto).isFavorite };
}
