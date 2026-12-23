import {
  Injectable,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as crypto from 'node:crypto';
import { User } from '../../domain/entities/user.entity';
import type { GoogleUserPayload } from '../../infrastructure/auth/authenticated-request.interface';

interface ExchangeEntry {
  token: string;
  expiresAt: number;
}

@Injectable()
export class AuthService {
  private readonly exchangeCodes = new Map<string, ExchangeEntry>();
  private readonly EXCHANGE_TTL_MS = 60_000; // 60 segundos, un solo uso

  constructor(
    @InjectRepository(User)
    private userRepo: Repository<User>,
    private jwtService: JwtService,
    private configService: ConfigService,
  ) {}

  private assertEmailAllowed(email: string): void {
    const rawAllowed = this.configService.get<string>('ALLOWED_EMAILS')?.trim();
    if (!rawAllowed) return;

    const allowedList = rawAllowed
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);

    if (
      allowedList.length > 0 &&
      !allowedList.includes(email.trim().toLowerCase())
    ) {
      throw new ForbiddenException(
        'Esta cuenta de Google no tiene acceso autorizado a CuarTech',
      );
    }
  }

  async validateGoogleUser(googleUser: GoogleUserPayload) {
    this.assertEmailAllowed(googleUser.email);

    let user = await this.userRepo.findOne({
      where: { email: googleUser.email },
    });

    if (!user) {
      user = this.userRepo.create({
        email: googleUser.email,
        firstName: googleUser.firstName,
        lastName: googleUser.lastName,
        picture: googleUser.picture,
      });
      await this.userRepo.save(user);
    } else {
      const hasProfileChanges =
        (googleUser.firstName && user.firstName !== googleUser.firstName) ||
        (googleUser.lastName && user.lastName !== googleUser.lastName) ||
        (googleUser.picture && user.picture !== googleUser.picture);

      if (hasProfileChanges) {
        user.firstName = googleUser.firstName || user.firstName;
        user.lastName = googleUser.lastName || user.lastName;
        user.picture = googleUser.picture || user.picture;
        await this.userRepo.save(user);
      }
    }

    const payload = { email: user.email, sub: user.id };
    return {
      access_token: this.jwtService.sign(payload),
      user,
    };
  }

  createExchangeCode(token: string): string {
    const now = Date.now();
    // Limpiamos códigos vencidos para evitar acumulación en memoria
    for (const [key, entry] of this.exchangeCodes.entries()) {
      if (entry.expiresAt <= now) {
        this.exchangeCodes.delete(key);
      }
    }

    const code = crypto.randomBytes(32).toString('hex');
    this.exchangeCodes.set(code, {
      token,
      expiresAt: now + this.EXCHANGE_TTL_MS,
    });
    return code;
  }

  consumeExchangeCode(code: string): { access_token: string } {
    const entry = this.exchangeCodes.get(code);
    // Siempre borramos de inmediato para garantizar uso único
    this.exchangeCodes.delete(code);

    if (!entry || entry.expiresAt <= Date.now()) {
      throw new UnauthorizedException(
        'El código de inicio de sesión es inválido o ha expirado',
      );
    }

    return { access_token: entry.token };
  }
}
