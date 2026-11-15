import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { CreateDictcardDto } from './dto/create-dictcard.dto';
import { UpdateDictcardDto, validateModuleTerms } from './dto/update-dictcard.dto';
import { UpdateTermDto, validateUpdateTerm } from './dto/update-term.dto';
import { UpdateTermFavoriteDto, validateUpdateTermFavorite } from './dto/update-term-favorite.dto';
import { PrismaService } from '../prisma/prisma.service';
import type { JwtUser } from '../auth/interfaces/jwt-user.interface';

@Injectable()
export class DictcardsService {
  constructor(private prisma: PrismaService) {}

  private moduleAccessWhere(user: JwtUser, id?: string): Prisma.ModuleWhereInput {
    return {
      ...(id ? { id } : {}),
      OR: [
        { userId: user.userId },
        { userId: null, author: user.username },
      ],
    };
  }

  create(user: JwtUser, createDictcardDto: CreateDictcardDto) {
    return this.prisma.module.create({
      data: {
        title: createDictcardDto.title,
        description: createDictcardDto.description,
        author: user.username,
        termCount: createDictcardDto.terms?.length || 0,
        userId: user.userId,
        terms: {
          create: createDictcardDto.terms?.map((term, position) => ({
            term: term.term,
            definition: term.definition,
            image: term.image,
            position,
          })),
        },
      },
      include: {
        terms: {
          orderBy: { position: 'asc' },
        },
      },
    });
  }

  findAll(user: JwtUser, skip?: number, take?: number, query?: string) {
    const title = query?.trim();
    return this.prisma.module.findMany({
      where: {
        ...this.moduleAccessWhere(user),
        ...(title ? {
          title: {
            // Treat SQL LIKE wildcards as literal characters in module titles.
            contains: title.replace(/[\\%_]/g, '\\$&'),
            mode: 'insensitive' as const,
          },
        } : {}),
      },
      skip,
      take,
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(user: JwtUser, id: string) {
    const module = await this.prisma.module.findFirst({
      where: this.moduleAccessWhere(user, id),
      include: {
        terms: {
          orderBy: { position: 'asc' },
        },
      },
    });

    if (!module) {
      throw new NotFoundException('Module not found');
    }

    return module;
  }

  async update(user: JwtUser, id: string, updateDictcardDto: UpdateDictcardDto) {
    const { title, description } = updateDictcardDto;
    const terms = validateModuleTerms(updateDictcardDto.terms);
    const retainedIds = terms?.flatMap((term) => term.id ? [term.id] : []) ?? [];

    return this.prisma.$transaction(async (tx) => {
      const existingModule = await tx.module.findFirst({
        where: this.moduleAccessWhere(user, id),
        select: { id: true },
      });

      if (!existingModule) {
        throw new NotFoundException('Module not found');
      }

      const retainedTerms = retainedIds.length ? await tx.term.findMany({
        where: { moduleId: existingModule.id, id: { in: retainedIds } },
        select: { id: true, term: true, definition: true, image: true, position: true },
      }) : [];

      if (retainedTerms.length !== retainedIds.length) {
        throw new BadRequestException('Existing terms must belong to this module');
      }

      const updatedModule = await tx.module.update({
        where: { id: existingModule.id },
        data: {
          title,
          description,
          termCount: terms ? terms.length : undefined,
        },
      });

      if (terms) {
        await tx.term.deleteMany({
          where: {
            moduleId: existingModule.id,
            ...(retainedIds.length ? { id: { notIn: retainedIds } } : {}),
          },
        });

        const retainedById = new Map(retainedTerms.map((term) => [term.id, term]));
        for (const [position, term] of terms.entries()) {
          if (!term.id) continue;
          const current = retainedById.get(term.id)!;
          if (current.term === term.term && current.definition === term.definition &&
              (term.image === undefined || current.image === term.image) && current.position === position) continue;
          await tx.term.update({
            where: { id: term.id, moduleId: existingModule.id },
            data: { term: term.term, definition: term.definition, image: term.image, position },
          });
        }

        const newTerms = terms.flatMap((term, position) => term.id ? [] : [{
          term: term.term,
          definition: term.definition,
          image: term.image,
          moduleId: existingModule.id,
          position,
        }]);
        if (newTerms.length > 0) {
          await tx.term.createMany({
            data: newTerms,
          });
        }
      }

      return updatedModule;
    });
  }

  async updateTerm(
    user: JwtUser,
    moduleId: string,
    termId: string,
    updateTermDto: UpdateTermDto,
  ) {
    const data = validateUpdateTerm(updateTermDto);
    return this.updateOwnedTerm(user, moduleId, termId, data);
  }

  async updateTermFavorite(
    user: JwtUser,
    moduleId: string,
    termId: string,
    updateTermFavoriteDto: UpdateTermFavoriteDto,
  ) {
    const data = validateUpdateTermFavorite(updateTermFavoriteDto);
    return this.updateOwnedTerm(user, moduleId, termId, data);
  }

  private async updateOwnedTerm(
    user: JwtUser,
    moduleId: string,
    termId: string,
    data: Prisma.TermUpdateInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existingModule = await tx.module.findFirst({
        where: this.moduleAccessWhere(user, moduleId),
        select: { id: true },
      });

      if (!existingModule) {
        throw new NotFoundException('Module not found');
      }

      const existingTerm = await tx.term.findFirst({
        where: { id: termId, moduleId: existingModule.id },
        select: { id: true },
      });

      if (!existingTerm) {
        throw new NotFoundException('Term not found');
      }

      // Match full-module saves' write order to avoid opposing row locks.
      await tx.module.update({
        where: { id: existingModule.id },
        data: { updatedAt: new Date() },
      });

      return tx.term.update({
        where: { id: existingTerm.id, moduleId: existingModule.id },
        data,
      });
    });
  }

  async remove(user: JwtUser, id: string) {
    const existingModule = await this.prisma.module.findFirst({
      where: this.moduleAccessWhere(user, id),
      select: { id: true },
    });

    if (!existingModule) {
      throw new NotFoundException('Module not found');
    }

    return this.prisma.module.delete({
      where: { id: existingModule.id },
    });
  }
}
