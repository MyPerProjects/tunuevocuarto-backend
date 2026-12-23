import { Module, Logger } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import type { StringValue } from 'ms';
import { User } from '../../domain/entities/user.entity';
import { AuthService } from '../../application/services/auth.service';
import { AuthController } from '../controllers/auth.controller';
import { GoogleStrategy } from './google.strategy';
import { JwtStrategy } from './jwt.strategy';

const logger = new Logger('AuthModule');

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    PassportModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const secret = config.get<string>('JWT_SECRET');
        const isProd = config.get<string>('NODE_ENV') === 'production';

        if (!secret) {
          if (isProd) {
            throw new Error(
              'JWT_SECRET es obligatorio en producción. Configúralo en tu archivo .env',
            );
          }
          logger.warn(
            'JWT_SECRET no está definido en .env. Usando clave temporal solo para desarrollo.',
          );
        }

        const expiresIn = (config.get<string>('JWT_EXPIRES_IN') ||
          '1d') as StringValue;

        return {
          secret: secret || 'DEV_ONLY_FALLBACK_JWT_SECRET_CHANGE_ME',
          signOptions: { expiresIn },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, GoogleStrategy, JwtStrategy],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
