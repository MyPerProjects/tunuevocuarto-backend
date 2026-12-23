import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import type { Repository } from 'typeorm';
import type { JwtService } from '@nestjs/jwt';
import type { ConfigService } from '@nestjs/config';
import type { User } from '../../domain/entities/user.entity';

describe('AuthService (Seguridad OAuth)', () => {
  let service: AuthService;
  let userRepo: { findOne: jest.Mock; create: jest.Mock; save: jest.Mock };
  let jwtService: { sign: jest.Mock };
  let configService: { get: jest.Mock };

  beforeEach(() => {
    userRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((u: unknown) => u),
      save: jest
        .fn()
        .mockImplementation((u: Record<string, unknown>) =>
          Promise.resolve({ id: 1, ...u }),
        ),
    };
    jwtService = { sign: jest.fn().mockReturnValue('fake.jwt.token') };
    configService = { get: jest.fn().mockReturnValue(undefined) };

    service = new AuthService(
      userRepo as unknown as Repository<User>,
      jwtService as unknown as JwtService,
      configService as unknown as ConfigService,
    );
  });

  it('canjea el código temporal una sola vez y rechaza reutilización', () => {
    const code = service.createExchangeCode('jwt.real.token');

    expect(code).toMatch(/^[a-f0-9]{64}$/);
    expect(service.consumeExchangeCode(code)).toEqual({
      access_token: 'jwt.real.token',
    });
    expect(() => service.consumeExchangeCode(code)).toThrow(
      UnauthorizedException,
    );
  });

  it('bloquea correos no autorizados cuando ALLOWED_EMAILS está configurado', async () => {
    configService.get.mockReturnValue('mama@gmail.com,admin@gmail.com');

    await expect(
      service.validateGoogleUser({
        email: 'intruso@gmail.com',
        firstName: 'Intruso',
        lastName: 'Test',
        picture: '',
        accessToken: 'abc',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('permite cualquier correo cuando ALLOWED_EMAILS no está definido', async () => {
    configService.get.mockReturnValue(undefined);

    const res = await service.validateGoogleUser({
      email: 'nuevo@gmail.com',
      firstName: 'Nuevo',
      lastName: 'Usuario',
      picture: '',
      accessToken: 'abc',
    });

    expect(res.access_token).toBe('fake.jwt.token');
  });
});
