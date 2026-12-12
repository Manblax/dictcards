import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { JwtUser } from '../interfaces/jwt-user.interface';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_SECRET || 'dev_jwt_secret_change_me',
    });
  }

  async validate(payload: {
    sub: string;
    sessionVersion?: number;
  }): Promise<JwtUser> {
    if (typeof payload.sub !== 'string') throw new UnauthorizedException();
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { username: true, sessionVersion: true },
    });
    // Tokens issued before the migration remain valid until the first reset.
    if (!user || user.sessionVersion !== (payload.sessionVersion ?? 0)) {
      throw new UnauthorizedException();
    }
    return { userId: payload.sub, username: user.username };
  }
}
