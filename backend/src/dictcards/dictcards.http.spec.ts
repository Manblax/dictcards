import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { PrismaService } from '../prisma/prisma.service';
import { DictcardsController } from './dictcards.controller';
import { DictcardsService } from './dictcards.service';

describe('single-term editing HTTP endpoint', () => {
  let app: INestApplication;
  let token: string;
  let modules: ReturnType<typeof moduleFixtures>;
  let terms: ReturnType<typeof termFixtures>;
  const prisma = {
    module: { findFirst: jest.fn(), update: jest.fn() },
    term: { findFirst: jest.fn(), update: jest.fn() },
    $transaction: jest.fn(),
  };
  const route = '/dictcards/module-1/terms/term-1';
  const draft = { term: 'hedged in', definition: 'surrounded by a hedge' };

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({
      imports: [PassportModule],
      controllers: [DictcardsController],
      providers: [
        DictcardsService,
        JwtStrategy,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    app = testingModule.createNestApplication();
    await app.init();
    token = new JwtService({
      secret: process.env.JWT_SECRET || 'dev_jwt_secret_change_me',
    }).sign({ sub: 'user-1', username: 'alice' });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    modules = moduleFixtures();
    terms = termFixtures();
    // Only persistence is replaced. Requests pass through Nest routing, the
    // real JWT strategy/guard, controller, validation, and service logic.
    prisma.module.findFirst.mockImplementation(async ({ where }) => {
      const module = modules.find((candidate) => candidate.id === where.id &&
        where.OR.some((owner: { userId: string | null; author?: string }) =>
          candidate.userId === owner.userId &&
          (owner.author === undefined || candidate.author === owner.author)));
      return module ? { id: module.id } : null;
    });
    prisma.term.findFirst.mockImplementation(async ({ where }) => {
      const term = terms.find((candidate) =>
        candidate.id === where.id && candidate.moduleId === where.moduleId);
      return term ? { id: term.id } : null;
    });
    prisma.term.update.mockImplementation(async ({ where, data }) => {
      const term = terms.find((candidate) =>
        candidate.id === where.id && candidate.moduleId === where.moduleId);
      if (!term) throw new Error('Term missing from test store');
      Object.assign(term, data, { updatedAt: new Date() });
      return { ...term };
    });
    prisma.module.update.mockImplementation(async ({ where, data }) => {
      const module = modules.find((candidate) => candidate.id === where.id);
      if (!module) throw new Error('Module missing from test store');
      Object.assign(module, data);
      return { ...module };
    });
    prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
  });

  afterAll(async () => {
    await app.close();
  });

  it.each([undefined, 'invalid-token'])('rejects missing or invalid JWTs (%p) before persistence', async (authorization) => {
    const pending = request(app.getHttpServer()).patch(route).send(draft);
    if (authorization) pending.set('Authorization', `Bearer ${authorization}`);
    await pending.expect(401);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('updates one owned term in place without changing siblings, metadata, order, or favorites', async () => {
    const sibling = { ...terms[1] };
    const otherTerm = { ...terms[2] };
    const moduleBefore = { ...modules[0] };
    const otherModule = { ...modules[1] };
    const response = await request(app.getHttpServer())
      .patch(route)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...draft, image: '/uploads/replacement.png', id: 'forged-id', position: 99, isFavorite: false })
      .expect(200);

    expect(response.body).toMatchObject({
      id: 'term-1', moduleId: 'module-1', ...draft,
      image: '/uploads/replacement.png', isFavorite: true, position: 0,
    });
    expect(terms).toHaveLength(3);
    expect(terms[0]).toMatchObject({ ...draft, id: 'term-1', position: 0, isFavorite: true });
    expect(terms[1]).toEqual(sibling);
    expect(terms[2]).toEqual(otherTerm);
    expect(modules[0]).toEqual({ ...moduleBefore, updatedAt: expect.any(Date) });
    expect(modules[0].updatedAt.getTime()).toBeGreaterThan(moduleBefore.updatedAt.getTime());
    expect(modules[1]).toEqual(otherModule);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it.each([
    '/dictcards/module-2/terms/term-3',
    '/dictcards/module-1/terms/term-3',
    '/dictcards/module-1/terms/missing',
  ])('returns 404 for inaccessible modules or terms outside the requested module: %s', async (path) => {
    const before = structuredClone({ modules, terms });
    await request(app.getHttpServer())
      .patch(path)
      .set('Authorization', `Bearer ${token}`)
      .send(draft)
      .expect(404);
    expect({ modules, terms }).toEqual(before);
    expect(prisma.term.update).not.toHaveBeenCalled();
    expect(prisma.module.update).not.toHaveBeenCalled();
  });

  it.each([
    {},
    [],
    { term: 'word' },
    { term: 4, definition: 'meaning' },
    { term: 'word', definition: null },
    { term: ' \n ', definition: '\t' },
    { ...draft, image: { url: '/image.png' } },
  ])('returns 400 for invalid JSON payload fields: %p', async (body) => {
    await request(app.getHttpServer())
      .patch(route)
      .set('Authorization', `Bearer ${token}`)
      .send(body)
      .expect(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    [{}, '/uploads/existing.png'],
    [{ image: null }, null],
  ])('preserves an omitted image and removes an explicit null image: %p', async (imagePayload, expectedImage) => {
    const response = await request(app.getHttpServer())
      .patch(route)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...draft, ...imagePayload })
      .expect(200);
    expect(response.body.image).toBe(expectedImage);
    expect(terms[0].image).toBe(expectedImage);
  });

  it('retains legacy owner access when the module has no userId', async () => {
    modules[0].userId = null;
    await request(app.getHttpServer())
      .patch(route)
      .set('Authorization', `Bearer ${token}`)
      .send(draft)
      .expect(200);
    expect(terms[0]).toMatchObject(draft);
  });
});

function moduleFixtures() {
  return [
    { id: 'module-1', userId: 'user-1' as string | null, author: 'alice', title: 'First module', termCount: 2, updatedAt: new Date('2020-01-01') },
    { id: 'module-2', userId: 'user-2' as string | null, author: 'bob', title: 'Other module', termCount: 1, updatedAt: new Date('2020-01-01') },
  ];
}

function termFixtures() {
  return [
    { id: 'term-1', moduleId: 'module-1', term: 'hedge', definition: 'A row of bushes', image: '/uploads/existing.png' as string | null, position: 0, isFavorite: true, updatedAt: new Date('2020-01-01') },
    { id: 'term-2', moduleId: 'module-1', term: 'bore', definition: 'To give birth', image: null, position: 1, isFavorite: false, updatedAt: new Date('2020-01-01') },
    { id: 'term-3', moduleId: 'module-2', term: 'peril', definition: 'Danger', image: null, position: 0, isFavorite: true, updatedAt: new Date('2020-01-01') },
  ];
}
