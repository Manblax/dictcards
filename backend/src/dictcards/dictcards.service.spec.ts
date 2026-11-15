import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DictcardsService } from './dictcards.service';
import { PrismaService } from '../prisma/prisma.service';
import type { JwtUser } from '../auth/interfaces/jwt-user.interface';
import { UpdateTermDto } from './dto/update-term.dto';
import { UpdateTermFavoriteDto } from './dto/update-term-favorite.dto';
import { UpdateDictcardDto } from './dto/update-dictcard.dto';

describe('DictcardsService', () => {
  let service: DictcardsService;
  let prisma: {
    module: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let transaction: {
    module: { findFirst: jest.Mock; update: jest.Mock };
    term: { findFirst: jest.Mock; findMany: jest.Mock; update: jest.Mock; deleteMany: jest.Mock; createMany: jest.Mock };
  };

  const user: JwtUser = {
    userId: 'user-1',
    username: 'alice',
  };

  beforeEach(async () => {
    transaction = {
      module: { findFirst: jest.fn(), update: jest.fn() },
      term: { findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
    };
    prisma = {
      module: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
      },
      $transaction: jest.fn(async (callback) => callback(transaction)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DictcardsService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<DictcardsService>(DictcardsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('scopes module lists to the authenticated user', async () => {
    prisma.module.findMany.mockResolvedValue([]);

    await service.findAll(user, 0, 20);

    expect(prisma.module.findMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { userId: 'user-1' },
          { userId: null, author: 'alice' },
        ],
      },
      skip: 0,
      take: 20,
      orderBy: { createdAt: 'desc' },
    });
  });

  it('searches titles case-insensitively while retaining access restrictions and pagination', async () => {
    await service.findAll(user, 20, 20, '  Test Lesson  ');

    expect(prisma.module.findMany).toHaveBeenCalledWith({
      where: {
        OR: [{ userId: 'user-1' }, { userId: null, author: 'alice' }],
        title: { contains: 'Test Lesson', mode: 'insensitive' },
      },
      skip: 20,
      take: 20,
      orderBy: { createdAt: 'desc' },
    });
  });

  it('treats wildcard characters in titles literally', async () => {
    await service.findAll(user, 0, 20, '100%_done');

    expect(prisma.module.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        title: { contains: '100\\%\\_done', mode: 'insensitive' },
      }),
    }));
  });

  it('stores the authenticated user as the module owner on create', async () => {
    prisma.module.create.mockResolvedValue({});

    await service.create(user, {
      title: 'Spanish',
      description: 'Basics',
      terms: [
        { term: 'hola', definition: 'hello' },
        { term: 'adios', definition: 'bye' },
      ],
    });

    expect(prisma.module.create).toHaveBeenCalledWith({
      data: {
        title: 'Spanish',
        description: 'Basics',
        author: 'alice',
        termCount: 2,
        userId: 'user-1',
        terms: {
          create: [
            {
              term: 'hola',
              definition: 'hello',
              image: undefined,
              position: 0,
            },
            {
              term: 'adios',
              definition: 'bye',
              image: undefined,
              position: 1,
            },
          ],
        },
      },
      include: {
        terms: {
          orderBy: { position: 'asc' },
        },
      },
    });
  });

  it('returns terms in their saved position order', async () => {
    prisma.module.findFirst.mockResolvedValue({ id: 'module-1', terms: [] });

    await service.findOne(user, 'module-1');

    expect(prisma.module.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'module-1',
        OR: [
          { userId: 'user-1' },
          { userId: null, author: 'alice' },
        ],
      },
      include: {
        terms: {
          orderBy: { position: 'asc' },
        },
      },
    });
  });

  describe('update module terms', () => {
    const existing = [
      { id: 'term-1', term: 'one', definition: 'first', image: null, position: 0 },
      { id: 'term-2', term: 'two', definition: 'second', image: '/two.png', position: 1 },
    ];

    beforeEach(() => {
      transaction.module.findFirst.mockResolvedValue({ id: 'module-1' });
      transaction.term.findMany.mockResolvedValue(existing);
    });

    it('retains existing IDs while updating content/order, deleting omitted terms, and creating new ones', async () => {
      await service.update(user, 'module-1', { terms: [
        { id: 'term-2', term: 'two', definition: 'updated second' },
        { id: 'term-1', term: 'one', definition: 'first' },
        { term: 'new', definition: 'new definition' },
      ] });

      expect(transaction.term.findMany).toHaveBeenCalledWith({
        where: { moduleId: 'module-1', id: { in: ['term-2', 'term-1'] } },
        select: { id: true, term: true, definition: true, image: true, position: true },
      });
      expect(transaction.term.deleteMany).toHaveBeenCalledWith({
        where: { moduleId: 'module-1', id: { notIn: ['term-2', 'term-1'] } },
      });
      expect(transaction.term.update).toHaveBeenNthCalledWith(1, {
        where: { id: 'term-2', moduleId: 'module-1' },
        data: { term: 'two', definition: 'updated second', image: undefined, position: 0 },
      });
      expect(transaction.term.update).toHaveBeenNthCalledWith(2, {
        where: { id: 'term-1', moduleId: 'module-1' },
        data: { term: 'one', definition: 'first', image: undefined, position: 1 },
      });
      expect(transaction.term.createMany).toHaveBeenCalledWith({ data: [
        { term: 'new', definition: 'new definition', image: undefined, moduleId: 'module-1', position: 2 },
      ] });
      expect(transaction.module.update).toHaveBeenCalledWith({
        where: { id: 'module-1' }, data: { title: undefined, description: undefined, termCount: 3 },
      });
    });

    it('does not rewrite retained cards whose content and position are unchanged', async () => {
      await service.update(user, 'module-1', { title: 'Renamed', terms: existing });
      expect(transaction.term.update).not.toHaveBeenCalled();
      expect(transaction.term.createMany).not.toHaveBeenCalled();
    });

    it('does not change terms during metadata-only saves', async () => {
      await service.update(user, 'module-1', { title: 'Renamed' });
      expect(transaction.term.findMany).not.toHaveBeenCalled();
      expect(transaction.term.deleteMany).not.toHaveBeenCalled();
      expect(transaction.term.update).not.toHaveBeenCalled();
      expect(transaction.term.createMany).not.toHaveBeenCalled();
    });

    it.each([{ terms: [] }, { terms: [{ term: 'replacement', definition: '' }] }])('keeps legacy ID-less replacement behavior: $terms', async ({ terms }) => {
      await service.update(user, 'module-1', { terms });
      expect(transaction.term.findMany).not.toHaveBeenCalled();
      expect(transaction.term.deleteMany).toHaveBeenCalledWith({ where: { moduleId: 'module-1' } });
      expect(transaction.term.update).not.toHaveBeenCalled();
      expect(transaction.term.createMany).toHaveBeenCalledTimes(terms.length ? 1 : 0);
    });

    it.each([
      [{ id: '', term: 'one', definition: '' }],
      [{ id: null, term: 'one', definition: '' }],
      [{ id: 123, term: 'one', definition: '' }],
      [{ id: 'same', term: 'one', definition: '' }, { id: 'same', term: 'two', definition: '' }],
      'invalid-list',
    ].map((terms) => ({ terms })))('rejects invalid or duplicate existing IDs before any transaction: $terms', async ({ terms }) => {
      await expect(service.update(user, 'module-1', { terms } as UpdateDictcardDto))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects unknown or foreign existing IDs before any write', async () => {
      transaction.term.findMany.mockResolvedValue([]);
      await expect(service.update(user, 'module-1', { terms: [{ id: 'foreign', term: 'word', definition: '' }] }))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(transaction.module.update).not.toHaveBeenCalled();
      expect(transaction.term.deleteMany).not.toHaveBeenCalled();
      expect(transaction.term.update).not.toHaveBeenCalled();
      expect(transaction.term.createMany).not.toHaveBeenCalled();
    });
  });

  describe('updateTermFavorite', () => {
    beforeEach(() => {
      transaction.module.findFirst.mockResolvedValue({ id: 'module-1' });
      transaction.term.findFirst.mockResolvedValue({ id: 'term-1' });
    });

    it.each([true, false])('updates only favorite state to %p and touches the module', async (isFavorite) => {
      const data = { isFavorite, term: 'ignored', id: 'ignored', image: 'ignored' };
      await service.updateTermFavorite(user, 'module-1', 'term-1', data);
      expect(transaction.term.update).toHaveBeenCalledWith({
        where: { id: 'term-1', moduleId: 'module-1' }, data: { isFavorite },
      });
      expect(transaction.module.update).toHaveBeenCalledWith({
        where: { id: 'module-1' }, data: { updatedAt: expect.any(Date) },
      });
    });

    it.each([null, [], {}, { isFavorite: 'true' }, { isFavorite: 1 }, { isFavorite: null }].map((value) => ({ value })))(
      'rejects non-boolean favorite updates before writing: $value', async ({ value }) => {
        await expect(service.updateTermFavorite(user, 'module-1', 'term-1', value as UpdateTermFavoriteDto))
          .rejects.toBeInstanceOf(BadRequestException);
        expect(prisma.$transaction).not.toHaveBeenCalled();
      },
    );
  });

  describe('updateTerm', () => {
    const input = { term: 'bore', definition: 'To give birth to young' };

    beforeEach(() => {
      transaction.module.findFirst.mockResolvedValue({ id: 'module-1' });
      transaction.term.findFirst.mockResolvedValue({ id: 'term-1' });
    });

    it('updates only the selected term in place and touches the module in one transaction', async () => {
      const savedTerm = {
        id: 'term-1',
        moduleId: 'module-1',
        ...input,
        image: '/uploads/existing.jpg',
        isFavorite: true,
        position: 3,
      };
      transaction.term.update.mockResolvedValue(savedTerm);

      await expect(service.updateTerm(user, 'module-1', 'term-1', input))
        .resolves.toEqual(savedTerm);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(transaction.module.findFirst).toHaveBeenCalledWith({
        where: {
          id: 'module-1',
          OR: [{ userId: 'user-1' }, { userId: null, author: 'alice' }],
        },
        select: { id: true },
      });
      expect(transaction.term.findFirst).toHaveBeenCalledWith({
        where: { id: 'term-1', moduleId: 'module-1' },
        select: { id: true },
      });
      expect(transaction.term.update).toHaveBeenCalledTimes(1);
      expect(transaction.term.update).toHaveBeenCalledWith({
        where: { id: 'term-1', moduleId: 'module-1' },
        data: input,
      });
      expect(transaction.module.update).toHaveBeenCalledWith({
        where: { id: 'module-1' },
        data: { updatedAt: expect.any(Date) },
      });
    });

    it.each(['/uploads/new.jpg', null])('explicitly changes the image to %p', async (image) => {
      await service.updateTerm(user, 'module-1', 'term-1', { ...input, image });

      expect(transaction.term.update).toHaveBeenCalledWith({
        where: { id: 'term-1', moduleId: 'module-1' },
        data: { ...input, image },
      });
    });

    it.each([
      { term: '', definition: 'A definition' },
      { term: 'A term', definition: '' },
    ])('allows one empty side and preserves entered whitespace', async (value) => {
      const draft = { ...value, term: ` ${value.term} ` };
      await service.updateTerm(user, 'module-1', 'term-1', draft);

      expect(transaction.term.update).toHaveBeenCalledWith(expect.objectContaining({
        data: draft,
      }));
    });

    it('ignores fields that cannot be changed through single-term editing', async () => {
      const request = {
        ...input,
        id: 'another-term',
        moduleId: 'another-module',
        isFavorite: false,
        position: 0,
      };

      await service.updateTerm(user, 'module-1', 'term-1', request);

      expect(transaction.term.update).toHaveBeenCalledWith(expect.objectContaining({
        data: input,
      }));
    });

    it('returns 404 without changing data when the module is unavailable to the user', async () => {
      transaction.module.findFirst.mockResolvedValue(null);

      await expect(service.updateTerm(user, 'module-1', 'term-1', input))
        .rejects.toThrow(new NotFoundException('Module not found'));

      expect(transaction.term.findFirst).not.toHaveBeenCalled();
      expect(transaction.term.update).not.toHaveBeenCalled();
      expect(transaction.module.update).not.toHaveBeenCalled();
    });

    it('returns 404 without changing data when the term is absent or belongs to another module', async () => {
      transaction.term.findFirst.mockResolvedValue(null);

      await expect(service.updateTerm(user, 'module-1', 'other-term', input))
        .rejects.toThrow(new NotFoundException('Term not found'));

      expect(transaction.term.findFirst).toHaveBeenCalledWith({
        where: { id: 'other-term', moduleId: 'module-1' },
        select: { id: true },
      });
      expect(transaction.term.update).not.toHaveBeenCalled();
      expect(transaction.module.update).not.toHaveBeenCalled();
    });

    it.each([
      null,
      [],
      'invalid',
      {},
      { term: 'word' },
      { definition: 'meaning' },
      { term: 1, definition: 'meaning' },
      { term: 'word', definition: null },
      { term: ' \n ', definition: '\t' },
      { ...input, image: 42 },
      { ...input, image: {} },
    ])('rejects malformed input before starting a write transaction: %p', async (value) => {
      await expect(service.updateTerm(user, 'module-1', 'term-1', value as UpdateTermDto))
        .rejects.toBeInstanceOf(BadRequestException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('propagates a transaction failure rather than returning a saved term', async () => {
      transaction.term.update.mockResolvedValue({ id: 'term-1', ...input });
      transaction.module.update.mockRejectedValue(new Error('Write failed'));

      await expect(service.updateTerm(user, 'module-1', 'term-1', input))
        .rejects.toThrow('Write failed');
    });
  });
});
