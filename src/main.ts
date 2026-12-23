import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ValidationPipe, Logger } from '@nestjs/common';
import helmet from 'helmet';

function resolveAllowedOrigins(): string[] {
  const origins = new Set<string>();

  if (process.env.CORS_ORIGINS) {
    process.env.CORS_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean)
      .forEach((o) => origins.add(o));
  }

  if (process.env.FRONTEND_REDIRECT_URL) {
    try {
      origins.add(new URL(process.env.FRONTEND_REDIRECT_URL).origin);
    } catch {
      // Ignoramos si la URL no tiene formato válido
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:4200');
  }

  return Array.from(origins);
}

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  process.on('unhandledRejection', (reason: unknown) => {
    logger.error('Promesa rechazada no manejada (unhandledRejection):', reason);
  });

  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Confía en 1 salto de proxy inverso (Nginx/Caddy) para obtener la IP real en ThrottlerGuard
  app.set('trust proxy', 1);

  // Permite que PM2 (SIGTERM/SIGINT) ejecute OnModuleDestroy limpiamente
  app.enableShutdownHooks();

  // Cabeceras HTTP de seguridad (protección contra XSS, clickjacking, MIME sniffing, etc.)
  app.use(helmet());

  // 1. Activación de validaciones globales para blindar los DTOs
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // 2. Swagger solo en desarrollo o si se habilita explícitamente
  const enableSwagger =
    process.env.NODE_ENV !== 'production' ||
    process.env.ENABLE_SWAGGER === 'true';

  if (enableSwagger) {
    const config = new DocumentBuilder()
      .setTitle('TuNuevoCuarto API')
      .setDescription(
        'Sistema de gestión de alquileres con autenticación Google y automatización de cobros',
      )
      .setVersion('1.0')
      .addTag('auth')
      .addTag('users')
      .addTag('properties')
      .addTag('tenants')
      .addTag('leases')
      .addTag('dashboard')
      .addTag('whatsapp')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          name: 'JWT',
          description: 'Ingresa tu access_token obtenido del login con Google',
          in: 'header',
        },
        'access-token',
      )
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api', app, document);
  }

  // 3. CORS restringido a orígenes permitidos
  const allowedOrigins = resolveAllowedOrigins();
  app.enableCors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : false,
    credentials: true,
  });
  logger.log(`CORS habilitado para: ${allowedOrigins.join(', ') || 'ninguno'}`);

  // 4. Iniciar el servidor
  const port = process.env.PORT ?? 3000;
  await app.listen(port);

  const url = await app.getUrl();
  logger.log(`Application is running on: ${url}`);
}

void bootstrap();
