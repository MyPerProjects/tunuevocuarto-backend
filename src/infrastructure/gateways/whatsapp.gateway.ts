import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;

  const allowed = new Set<string>();
  if (process.env.CORS_ORIGINS) {
    process.env.CORS_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean)
      .forEach((o) => allowed.add(o));
  }

  if (process.env.FRONTEND_REDIRECT_URL) {
    try {
      allowed.add(new URL(process.env.FRONTEND_REDIRECT_URL).origin);
    } catch {
      // Ignoramos si no es una URL válida
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    allowed.add('http://localhost:4200');
  }

  return allowed.has(origin);
}

@WebSocketGateway({
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (isOriginAllowed(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Origen WebSocket no permitido por CORS'), false);
      }
    },
    credentials: true,
  },
  namespace: 'whatsapp',
})
@Injectable()
export class WhatsappGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(WhatsappGateway.name);

  constructor(private readonly jwtService: JwtService) {}

  handleConnection(client: Socket) {
    try {
      const authToken: unknown = client.handshake.auth?.token;
      const headerAuth = client.handshake.headers?.authorization;
      const token =
        typeof authToken === 'string' && authToken.trim()
          ? authToken.trim()
          : typeof headerAuth === 'string'
            ? headerAuth.replace(/^Bearer\s+/i, '').trim()
            : '';

      if (!token) {
        this.logger.warn(
          `Conexión WebSocket rechazada sin token (socket ${client.id})`,
        );
        client.disconnect(true);
        return;
      }

      const payload = this.jwtService.verify<{ sub?: number | string }>(token);
      const userId = Number(payload?.sub);

      if (!userId || Number.isNaN(userId)) {
        this.logger.warn(
          `Conexión WebSocket rechazada por token sin sub válido (socket ${client.id})`,
        );
        client.disconnect(true);
        return;
      }

      (client.data as { userId?: number }).userId = userId;
      void client.join(this.getUserRoom(userId));
      this.logger.log(
        `Cliente WebSocket autenticado para usuario ${userId} (socket ${client.id})`,
      );
    } catch {
      this.logger.warn(
        `Conexión WebSocket rechazada por JWT inválido o expirado (socket ${client.id})`,
      );
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    const userId = (client.data as { userId?: number } | undefined)?.userId;
    if (userId) {
      this.logger.log(
        `Cliente WebSocket desconectado de usuario ${userId} (socket ${client.id})`,
      );
    }
  }

  private getUserRoom(userId: number): string {
    return `user_${userId}`;
  }

  emitQrCode(data: { userId: number; qr: string }) {
    this.server.to(this.getUserRoom(data.userId)).emit('qr_code', data);
  }

  emitStatus(data: {
    userId: number;
    status: 'DISCONNECTED' | 'LOADING' | 'CONNECTED';
  }) {
    this.server
      .to(this.getUserRoom(data.userId))
      .emit('connection_status', data);
  }
}
