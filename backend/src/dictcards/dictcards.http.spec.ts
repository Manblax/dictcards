import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { PrismaService } from '../prisma/prisma.service';
import { DictcardsController } from './dictcards.controller';
import { DictcardsService } from './dictcards.service';

describe('dictcard term HTTP endpoints', () => {
  let app: INestApplication;
  let token: string;
  let modules: ReturnType<typeof moduleFixtures>;
  let terms: ReturnType<typeof termFixtures>;
  let nextTermId: number;
  const prisma = {
    user: { findUnique: async () => ({ username: 'alice', sessionVersion: 0 }) },
    module: { findFirst: jest.fn(), update: jest.fn() },
    term: { findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn(), createMany: jest.fn(), deleteMany: jest.fn() },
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
    nextTermId = 0;
    // Only persistence is replaced. Requests pass through Nest routing, the
    // real JWT strategy/guard, controller, validation, and service logic.
    prisma.module.findFirst.mockImplementation(async ({ where, include }) => {
      const module = modules.find((candidate) => candidate.id === where.id &&
        where.OR.some((owner: { userId: string | null; author?: string }) =>
          candidate.userId === owner.userId &&
          (owner.author === undefined || candidate.author === owner.author)));
      if (!module) return null;
      return include?.terms ? {
        ...module,
        terms: terms.filter((term) => term.moduleId === module.id).sort((a, b) => a.position - b.position),
      } : { id: module.id };
    });
    prisma.term.findFirst.mockImplementation(async ({ where }) => {
      const term = terms.find((candidate) =>
        candidate.id === where.id && candidate.moduleId === where.moduleId);
      return term ? { id: term.id } : null;
    });
    prisma.term.findMany.mockImplementation(async ({ where }) => terms.filter((term) =>
      term.moduleId === where.moduleId && where.id.in.includes(term.id)).map((term) => ({ ...term })));
    prisma.term.update.mockImplementation(async ({ where, data }) => {
      const term = terms.find((candidate) =>
        candidate.id === where.id && candidate.moduleId === where.moduleId);
      if (!term) throw new Error('Term missing from test store');
      Object.assign(term, definedFields(data), { updatedAt: new Date() });
      return { ...term };
    });
    prisma.term.deleteMany.mockImplementation(async ({ where }) => {
      const before = terms.length;
      terms = terms.filter((term) => term.moduleId !== where.moduleId || where.id?.notIn?.includes(term.id));
      return { count: before - terms.length };
    });
    prisma.term.createMany.mockImplementation(async ({ data }) => {
      for (const value of data) {
        terms.push({ id: `created-${++nextTermId}`, image: null, isFavorite: false, updatedAt: new Date(), ...definedFields(value) } as ReturnType<typeof termFixtures>[number]);
      }
      return { count: data.length };
    });
    prisma.module.update.mockImplementation(async ({ where, data }) => {
      const module = modules.find((candidate) => candidate.id === where.id);
      if (!module) throw new Error('Module missing from test store');
      Object.assign(module, definedFields(data));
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

  describe('favorites', () => {
    it.each([undefined, 'invalid-token'])('requires authentication for favorite updates (%p)', async (authorization) => {
      const pending = request(app.getHttpServer()).patch(`${route}/favorite`).send({ isFavorite: false });
      if (authorization) pending.set('Authorization', `Bearer ${authorization}`);
      await pending.expect(401);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it.each([true, false])('persists favorite=%p without changing text, images, siblings, IDs, or count', async (isFavorite) => {
      const before = structuredClone({ modules, terms });
      const response = await request(app.getHttpServer())
        .patch(`${route}/favorite`).set('Authorization', `Bearer ${token}`)
        .send({ isFavorite, term: 'ignored', definition: 'ignored', image: null, position: 99 })
        .expect(200);
      expect(response.body).toMatchObject({ ...before.terms[0], updatedAt: expect.any(String), isFavorite });
      expect(terms[0]).toEqual({ ...before.terms[0], updatedAt: expect.any(Date), isFavorite });
      expect(terms.slice(1)).toEqual(before.terms.slice(1));
      expect(modules[0]).toEqual({ ...before.modules[0], updatedAt: expect.any(Date) });
      expect(modules[1]).toEqual(before.modules[1]);
      const reloaded = await request(app.getHttpServer()).get('/dictcards/module-1')
        .set('Authorization', `Bearer ${token}`).expect(200);
      expect(reloaded.body.terms.find((term: { id: string }) => term.id === 'term-1').isFavorite).toBe(isFavorite);
    });

    it.each([
      '/dictcards/module-2/terms/term-3/favorite',
      '/dictcards/module-1/terms/term-3/favorite',
      '/dictcards/module-1/terms/missing/favorite',
    ])('rejects inaccessible or unrelated terms: %s', async (path) => {
      const before = structuredClone({ modules, terms });
      await request(app.getHttpServer()).patch(path).set('Authorization', `Bearer ${token}`)
        .send({ isFavorite: true }).expect(404);
      expect({ modules, terms }).toEqual(before);
      expect(prisma.term.update).not.toHaveBeenCalled();
    });

    it.each([{}, [], { isFavorite: 'true' }, { isFavorite: 1 }, { isFavorite: null }].map((body) => ({ body })))(
      'rejects non-boolean favorite payloads: $body', async ({ body }) => {
        await request(app.getHttpServer()).patch(`${route}/favorite`).set('Authorization', `Bearer ${token}`)
          .send(body).expect(400);
        expect(prisma.$transaction).not.toHaveBeenCalled();
      },
    );
  });

  describe('whole-module editing', () => {
    it('preserves IDs/favorites when editing and reordering cards, while creating new cards unstarred', async () => {
      const otherTerm = { ...terms[2] };
      await request(app.getHttpServer()).patch('/dictcards/module-1').set('Authorization', `Bearer ${token}`)
        .send({ title: 'Edited module', terms: [
          { id: 'term-2', term: 'bore', definition: 'Second first', isFavorite: true },
          { id: 'term-1', term: 'hedge edited', definition: 'First second', isFavorite: false },
          { term: 'new', definition: 'New card', isFavorite: true },
        ] }).expect(200);

      const reloaded = await request(app.getHttpServer()).get('/dictcards/module-1')
        .set('Authorization', `Bearer ${token}`).expect(200);
      expect(reloaded.body).toMatchObject({ title: 'Edited module', termCount: 3 });
      expect(reloaded.body.terms).toEqual([
        expect.objectContaining({ id: 'term-2', definition: 'Second first', position: 0, isFavorite: false }),
        expect.objectContaining({ id: 'term-1', term: 'hedge edited', position: 1, image: '/uploads/existing.png', isFavorite: true }),
        expect.objectContaining({ id: 'created-1', term: 'new', position: 2, isFavorite: false }),
      ]);
      expect(terms.find((term) => term.id === 'term-3')).toEqual(otherTerm);
    });

    it('deletes omitted cards while retaining the selected existing card and its favorite', async () => {
      await request(app.getHttpServer()).patch('/dictcards/module-1').set('Authorization', `Bearer ${token}`)
        .send({ terms: [{ id: 'term-1', term: 'hedge', definition: 'A row of bushes' }] }).expect(200);
      expect(terms.map((term) => term.id)).toEqual(['term-1', 'term-3']);
      expect(terms[0].isFavorite).toBe(true);
      expect(modules[0].termCount).toBe(1);
    });

    it('keeps legacy ID-less replacement requests compatible', async () => {
      await request(app.getHttpServer()).patch('/dictcards/module-1').set('Authorization', `Bearer ${token}`)
        .send({ terms: [{ term: 'replacement', definition: '' }] }).expect(200);
      expect(terms.filter((term) => term.moduleId === 'module-1')).toEqual([
        expect.objectContaining({ id: 'created-1', term: 'replacement', position: 0, isFavorite: false }),
      ]);
      expect(terms.some((term) => term.id === 'term-3')).toBe(true);
    });

    it.each([
      [{ id: 'term-3', term: 'foreign', definition: '' }],
      [{ id: 'missing', term: 'missing', definition: '' }],
      [{ id: '', term: 'empty', definition: '' }],
      [{ id: 7, term: 'wrong type', definition: '' }],
      [{ id: 'term-1', term: 'first', definition: '' }, { id: 'term-1', term: 'duplicate', definition: '' }],
    ].map((bodyTerms) => ({ bodyTerms })))('rejects invalid, foreign, or duplicate IDs before any write: $bodyTerms', async ({ bodyTerms }) => {
      const before = structuredClone({ modules, terms });
      await request(app.getHttpServer()).patch('/dictcards/module-1').set('Authorization', `Bearer ${token}`)
        .send({ title: 'Must not change', terms: bodyTerms }).expect(400);
      expect({ modules, terms }).toEqual(before);
      expect(prisma.module.update).not.toHaveBeenCalled();
      expect(prisma.term.update).not.toHaveBeenCalled();
      expect(prisma.term.deleteMany).not.toHaveBeenCalled();
      expect(prisma.term.createMany).not.toHaveBeenCalled();
    });
  });
});

function definedFields(data: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
}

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
