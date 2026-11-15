import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { CreateDictcardDto } from './create-dictcard.dto';
import { UpdateTermDto, validateUpdateTerm } from './update-term.dto';

export class UpdateModuleTermDto extends UpdateTermDto {
  @ApiPropertyOptional({ description: 'Existing term ID. Omit for new terms.' })
  id?: string;
}

export class UpdateDictcardDto extends PartialType(OmitType(CreateDictcardDto, ['terms'] as const)) {
  @ApiPropertyOptional({ type: () => [UpdateModuleTermDto] })
  terms?: UpdateModuleTermDto[];
}

export function validateModuleTerms(input: unknown): UpdateModuleTermDto[] | undefined {
  if (input === undefined) return undefined;
  if (!Array.isArray(input)) throw new BadRequestException('Terms must be an array');

  const seenIds = new Set<string>();
  return input.map((value: unknown) => {
    const fields = validateUpdateTerm(value);
    const id = (value as Record<string, unknown>).id;
    if (id === undefined) return fields;
    if (typeof id !== 'string' || !id.trim()) {
      throw new BadRequestException('Existing term ID must be a nonempty string');
    }
    if (seenIds.has(id)) throw new BadRequestException('Duplicate term IDs');
    seenIds.add(id);
    return { ...fields, id };
  });
}
