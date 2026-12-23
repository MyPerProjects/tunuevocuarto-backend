import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { JwtUserPayload } from './authenticated-request.interface';

interface RawJwtPayload {
  sub?: number;
  email?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(configService: ConfigService) {
    const secret = configService.get<string>('JWT_SECRET');
    const isProd = configService.get<string>('NODE_ENV') === 'production';

    if (!secret && isProd) {
      throw new Error(
        'JWT_SECRET es obligatorio en producción. Configúralo en tu archivo .env',
      );
    }

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret || 'DEV_ONLY_FALLBACK_JWT_SECRET_CHANGE_ME',
    });
  }

  validate(payload: RawJwtPayload): JwtUserPayload {
    if (!payload || !payload.sub || !payload.email) {
      throw new UnauthorizedException(
        'Token de autenticación inválido o alterado',
      );
    }

    return {
      userId: payload.sub,
      id: payload.sub,
      email: payload.email,
    };
  }
}
