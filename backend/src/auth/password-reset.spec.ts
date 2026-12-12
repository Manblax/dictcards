import {
  INestApplication,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { createTransport } from 'nodemailer';
import request from 'supertest';
import { PrismaService } from '../prisma/prisma.service';
import { AuthModule } from './auth.module';
import { PasswordResetService } from './password-reset.service';
import { JwtStrategy } from './strategies/jwt.strategy';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

describe('Password recovery', () => {
  const originalEnv = { ...process.env };
  const email = 'reader@example.com';
  const user = {
    updateMany: jest.fn<
      Promise<{ count: number }>,
      [Prisma.UserUpdateManyArgs]
    >(),
    findUnique: jest.fn<Promise<unknown>, [Prisma.UserFindUniqueArgs]>(),
  };
  const sendMail = jest.fn<
    Promise<void>,
    [{ to: { address: string }; text: string }]
  >();
  const token = randomBytes(32).toString('base64url');
  const password = 'Новый пароль';
  let app: INestApplication<Server>;

  beforeAll(async () => {
    process.env.FRONTEND_URL = 'https://app.example.com';
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_FROM = 'dictcards@example.com';
    delete process.env.SMTP_PORT;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASSWORD;
    (createTransport as jest.Mock).mockReturnValue({ sendMail });
    const module = await Test.createTestingModule({ imports: [AuthModule] })
      .overrideProvider(PrismaService)
      .useValue({ user })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    user.updateMany.mockReset().mockResolvedValue({ count: 1 });
    user.findUnique.mockReset().mockResolvedValue({ email });
    sendMail.mockReset().mockResolvedValue(undefined);
  });

  afterAll(async () => {
    await app.close();
    process.env = originalEnv;
  });

  const forgot = (address: unknown) =>
    request(app.getHttpServer())
      .post('/auth/forgot-password')
      .send({ email: address });
  const confirm = (value: unknown, secret: unknown) =>
    request(app.getHttpServer())
      .post('/auth/reset-password')
      .send({ token: value, password: secret });

  it('emails only the configured frontend link, stores a digest, and hides account and cooldown status', async () => {
    const start = Date.now();
    const response = await forgot(` ${email} `)
      .set('Host', 'untrusted.example')
      .expect(202);
    expect(response.text).toBe('');
    const message = sendMail.mock.calls[0][0];
    expect(message.to.address).toBe(email);
    const link = new URL(message.text.split('\n')[1]);
    expect(link.origin + link.pathname + link.search).toBe(
      'https://app.example.com/reset-password',
    );
    const value = new URLSearchParams(link.hash.slice(1)).get('token')!;
    expect(value).toMatch(/^[\w-]{43}$/);
    const { where, data } = user.updateMany.mock.calls[0][0];
    expect(where?.email).toBe(email);
    expect(data.passwordResetHash).toBe(
      createHash('sha256').update(value).digest('hex'),
    );
    const expires = (data.passwordResetExpiresAt as Date).getTime();
    expect(expires).toBeGreaterThanOrEqual(start + 30 * 60_000);
    expect(expires).toBeLessThanOrEqual(Date.now() + 30 * 60_000);
    expect(where?.OR).toEqual([
      { passwordResetExpiresAt: null },
      {
        passwordResetExpiresAt: {
          lte: new Date(expires - 60_000),
        },
      },
    ]);
    user.updateMany.mockResolvedValue({ count: 0 });
    for (const address of [email, 'unknown@example.com']) {
      const other = await forgot(address).expect(202);
      expect(other.text).toBe(response.text);
    }
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('does not issue links when email is disabled', async () => {
    delete process.env.SMTP_HOST;
    const service = new PasswordResetService(app.get(PrismaService));
    await expect(service.request(email)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(user.updateMany).not.toHaveBeenCalled();
  });

  it('rejects malformed or multiple addresses and invalid passwords before any database calls', async () => {
    for (const address of [
      null,
      1,
      'user',
      'a@b.com,c@example.com',
      'user\r\n@example.com',
    ]) {
      await forgot(address).expect(400);
    }
    await confirm('invalid', password).expect(410);
    for (const invalid of [null, 42, '       ', 'short', 'я'.repeat(37)]) {
      await confirm(token, invalid).expect(400);
    }
    expect(user.updateMany).not.toHaveBeenCalled();
    expect(user.findUnique).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('hashes the password, clears the link and revokes sessions in one conditional write', async () => {
    const start = Date.now();
    await confirm(token, password).expect(204);
    const { where, data } = user.updateMany.mock.calls[0][0];
    expect(where?.passwordResetHash).toBe(
      createHash('sha256').update(token).digest('hex'),
    );
    const expiry = where?.passwordResetExpiresAt as { gt: Date };
    expect(expiry.gt.getTime()).toBeGreaterThanOrEqual(start);
    expect(data).toMatchObject({
      passwordResetHash: null,
      passwordResetExpiresAt: null,
      sessionVersion: { increment: 1 },
    });
    expect(await bcrypt.compare(password, data.password as string)).toBe(true);
    expect(sendMail.mock.calls[0][0].text).not.toContain(password);
  });

  it('refuses expired tokens and concurrent reuse, without sending a change notification', async () => {
    user.findUnique.mockResolvedValueOnce(null);
    await confirm(token, password).expect(410);
    const { where } = user.findUnique.mock.calls[0][0];
    expect(where.passwordResetHash).toBe(
      createHash('sha256').update(token).digest('hex'),
    );
    expect(where.passwordResetExpiresAt).toHaveProperty('gt', expect.any(Date));
    expect(user.updateMany).not.toHaveBeenCalled();
    user.updateMany.mockResolvedValueOnce({ count: 0 });
    await confirm(token, password).expect(410);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('accepts legacy JWTs until recovery and requires the current version afterwards', async () => {
    const strategy = app.get(JwtStrategy);
    user.findUnique.mockResolvedValue({
      username: 'reader',
      sessionVersion: 0,
    });
    await expect(strategy.validate({ sub: '1' })).resolves.toHaveProperty(
      'userId',
      '1',
    );
    user.findUnique.mockResolvedValue({
      username: 'reader',
      sessionVersion: 2,
    });
    await expect(strategy.validate({ sub: '1' })).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(
      strategy.validate({ sub: '1', sessionVersion: 1 }),
    ).rejects.toThrow(UnauthorizedException);
    await expect(
      strategy.validate({ sub: '1', sessionVersion: 2 }),
    ).resolves.toHaveProperty('userId', '1');
  });
});
