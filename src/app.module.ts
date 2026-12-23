import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PropertyModule } from './infrastructure/persistence/property.module';
import { AuthModule } from './infrastructure/auth/auth.module';
import { UsersModule } from './infrastructure/persistence/users.module';
import { WhatsappModule } from './infrastructure/modules/whatsapp.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 120,
      },
    ]),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const dbHost = config.get<string>('DB_HOST')?.trim();
        const isProd = config.get<string>('NODE_ENV') === 'production';
        const syncEnv = config.get<string>('DB_SYNCHRONIZE');
        const synchronize =
          syncEnv !== undefined ? syncEnv === 'true' : !isProd;

        const isLocalHost =
          !dbHost ||
          dbHost === 'localhost' ||
          dbHost === '127.0.0.1' ||
          dbHost === '::1';
        const sslEnv = config.get<string>('DB_SSL');
        const useSsl = sslEnv !== undefined ? sslEnv === 'true' : !isLocalHost;
        const rejectUnauthorized =
          config.get<string>('DB_SSL_REJECT_UNAUTHORIZED') !== 'false';

        return {
          type: 'postgres',
          host: dbHost,
          port: parseInt(config.get<string>('DB_PORT') || '5432', 10),
          username: config.get<string>('DB_USERNAME'),
          password: config.get<string>('DB_PASSWORD'),
          database: config.get<string>('DB_NAME'),
          autoLoadEntities: true,
          synchronize,
          ssl: useSsl ? { rejectUnauthorized } : false,
        };
      },
    }),
    PropertyModule,
    AuthModule,
    UsersModule,
    WhatsappModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
