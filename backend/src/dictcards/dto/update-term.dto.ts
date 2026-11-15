import { BadRequestException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateTermDto {
  @ApiProperty({ example: 'ubiquitous' })
  term!: string;

  @ApiProperty({ example: 'Present, appearing, or found everywhere' })
  definition!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Omit to keep the current image; use null to remove it.',
  })
  image?: string | null;
}

export function validateUpdateTerm(input: unknown): UpdateTermDto {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException('Term update must be an object');
  }

  const { term, definition, image } = input as Record<string, unknown>;

  if (typeof term !== 'string' || typeof definition !== 'string') {
    throw new BadRequestException('Term and definition must be strings');
  }

  if (!term.trim() && !definition.trim()) {
    throw new BadRequestException('Enter a term or definition');
  }

  if (image !== undefined && image !== null && typeof image !== 'string') {
    throw new BadRequestException('Image must be a string or null');
  }

  return {
    term,
    definition,
    ...(image !== undefined ? { image } : {}),
  };
}
