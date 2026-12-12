import {
  BadRequestException,
  GoneException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import {
  createPasswordResetMailer,
  RESET_MINUTES,
} from './password-reset-mail';

const MINUTE = 60_000;
const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class PasswordResetService {
  private readonly mailer = createPasswordResetMailer();

  constructor(private readonly prisma: PrismaService) {}

  async request(input: unknown) {
    const email = typeof input === 'string' ? input.trim() : '';
    if (email.length > 254 || !EMAIL.test(email)) {
      throw new BadRequestException('Invalid email');
    }
    if (!this.mailer) throw new ServiceUnavailableException();

    const token = randomBytes(32).toString('base64url');
    const expires = Date.now() + RESET_MINUTES * MINUTE;
    // Reserve at most one send per minute per account, even across instances.
    const { count } = await this.prisma.user.updateMany({
      where: {
        email,
        OR: [
          { passwordResetExpiresAt: null },
          { passwordResetExpiresAt: { lte: new Date(expires - MINUTE) } },
        ],
      },
      data: {
        passwordResetHash: digest(token),
        passwordResetExpiresAt: new Date(expires),
      },
    });

    // Unknown and rate-limited addresses receive the same response, without waiting for SMTP.
    if (count === 1) void this.mailer.link(email, token);
  }

  async confirm(token: unknown, password: unknown) {
    if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) {
      throw new GoneException();
    }
    if (
      typeof password !== 'string' ||
      Array.from(password).length < 8 ||
      !password.trim() ||
      Buffer.byteLength(password) > 72
    ) {
      throw new BadRequestException('Invalid password');
    }

    const passwordResetHash = digest(token);
    const user = await this.prisma.user.findUnique({
      where: { passwordResetHash, passwordResetExpiresAt: { gt: new Date() } },
      select: { email: true },
    });
    if (!user) throw new GoneException();

    const hash = await bcrypt.hash(password, 10);
    // Recheck expiry and consume the token atomically after hashing.
    const { count } = await this.prisma.user.updateMany({
      where: { passwordResetHash, passwordResetExpiresAt: { gt: new Date() } },
      data: {
        password: hash,
        passwordResetHash: null,
        passwordResetExpiresAt: null,
        sessionVersion: { increment: 1 },
      },
    });
    if (count !== 1) throw new GoneException();
    void this.mailer?.changed(user.email);
  }
}
