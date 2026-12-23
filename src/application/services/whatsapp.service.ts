import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import pino from 'pino';
import type { WASocket, ConnectionState } from '@whiskeysockets/baileys';
import { WhatsappGateway } from '../../infrastructure/gateways/whatsapp.gateway';

type ConnectionStatus = 'DISCONNECTED' | 'LOADING' | 'CONNECTED';

interface SessionState {
  socket: WASocket | null;
  isReady: boolean;
  latestQr: string;
  connectionStatus: ConnectionStatus;
  reconnectAttempts: number;
  manualLogout: boolean;
}

interface DisconnectError {
  output?: {
    statusCode?: number;
  };
}

@Injectable()
export class WhatsappService implements OnModuleInit, OnModuleDestroy {
  private readonly usersSessions = new Map<number, SessionState>();
  private readonly reconnectTimers = new Map<number, NodeJS.Timeout>();
  private readonly initializingUsers = new Set<number>();
  private readonly logger = new Logger(WhatsappService.name);
  private readonly authRootDir = path.join(process.cwd(), '.baileys_auth');
  private readonly baileysLogger = pino({ level: 'silent' });
  private baileysModule: typeof import('@whiskeysockets/baileys') | null = null;
  private isShuttingDown = false;

  constructor(private readonly whatsappGateway: WhatsappGateway) {}

  onModuleInit() {
    // Restauramos en segundo plano las sesiones previamente vinculadas en disco
    // sin bloquear el arranque del servidor HTTP.
    void this.restorePersistedSessions();
  }

  onModuleDestroy() {
    this.isShuttingDown = true;
    this.logger.log('Cerrando conexiones activas de WhatsApp (Baileys)...');

    for (const timer of this.reconnectTimers.values()) {
      clearTimeout(timer);
    }
    this.reconnectTimers.clear();

    for (const [userId, state] of this.usersSessions.entries()) {
      try {
        void state.socket?.end(undefined);
        this.logger.log(`[Usuario ${userId}] Socket de WhatsApp cerrado.`);
      } catch (err: unknown) {
        this.logger.warn(
          `[Usuario ${userId}] Error cerrando socket en shutdown: ${this.getErrorMessage(err)}`,
        );
      }
    }

    this.usersSessions.clear();
  }

  private getErrorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
  }

  private async loadBaileys() {
    if (!this.baileysModule) {
      this.baileysModule = await import('@whiskeysockets/baileys');
    }
    return this.baileysModule;
  }

  private getSessionDir(userId: number): string {
    return path.join(this.authRootDir, `session_user_${userId}`);
  }

  private async restorePersistedSessions() {
    try {
      const entries = await fs.readdir(this.authRootDir, {
        withFileTypes: true,
      });

      const userIds: number[] = [];
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const match = /^session_user_(\d+)$/.exec(entry.name);
        if (!match) continue;

        const credsPath = path.join(this.authRootDir, entry.name, 'creds.json');
        try {
          await fs.access(credsPath);
          userIds.push(parseInt(match[1], 10));
        } catch {
          // Carpeta sin credenciales completas aún; no es necesario restaurarla
        }
      }

      if (userIds.length === 0) return;

      this.logger.log(
        `Restaurando ${userIds.length} sesión(es) persistida(s) de WhatsApp al iniciar...`,
      );

      for (const userId of userIds) {
        if (this.isShuttingDown) break;
        await this.getOrCreateClient(userId).catch((err: unknown) => {
          this.logger.error(
            `Error restaurando sesión de WhatsApp para usuario ${userId}: ${this.getErrorMessage(err)}`,
          );
        });
        await this.delay(1500);
      }
    } catch {
      // Si la carpeta .baileys_auth aún no existe, es normal en el primer arranque
    }
  }

  async getOrCreateClient(userId: number): Promise<WASocket | null> {
    if (this.isShuttingDown) return null;

    const existing = this.usersSessions.get(userId);
    if (existing?.socket) {
      return existing.socket;
    }

    if (this.initializingUsers.has(userId)) {
      return null;
    }

    this.initializingUsers.add(userId);

    try {
      this.logger.log(
        `Iniciando conexión Baileys de WhatsApp para el usuario dueño: ${userId}`,
      );

      const sessionDir = this.getSessionDir(userId);
      await fs.mkdir(sessionDir, { recursive: true });

      const baileys = await this.loadBaileys();
      const makeWASocket = baileys.makeWASocket ?? baileys.default;
      const { useMultiFileAuthState, fetchLatestBaileysVersion } = baileys;

      const { state, saveCreds } = await useMultiFileAuthState(sessionDir);

      let version: [number, number, number] | undefined;
      try {
        const latest = await fetchLatestBaileysVersion();
        version = latest.version;
      } catch (err: unknown) {
        this.logger.warn(
          `[Usuario ${userId}] No se pudo consultar la última versión de WA, usando versión por defecto: ${this.getErrorMessage(err)}`,
        );
      }

      const sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: state,
        logger: this.baileysLogger,
        browser: ['CuarTech', 'Chrome', '1.0.0'],
        syncFullHistory: false,
        markOnlineOnConnect: false,
      });

      const previousAttempts = existing?.reconnectAttempts ?? 0;
      const sessionState: SessionState = {
        socket: sock,
        isReady: false,
        latestQr: '',
        connectionStatus: 'LOADING',
        reconnectAttempts: previousAttempts,
        manualLogout: false,
      };

      this.usersSessions.set(userId, sessionState);
      this.whatsappGateway.emitStatus({ userId, status: 'LOADING' });

      sock.ev.on('creds.update', () => {
        void saveCreds();
      });
      sock.ev.on('connection.update', (update) => {
        void this.handleConnectionUpdate(userId, sock, sessionState, update);
      });

      return sock;
    } catch (err: unknown) {
      this.logger.error(
        `Error inicializando Baileys para usuario ${userId}: ${this.getErrorMessage(err)}`,
      );
      this.whatsappGateway.emitStatus({ userId, status: 'DISCONNECTED' });
      return null;
    } finally {
      this.initializingUsers.delete(userId);
    }
  }

  private async handleConnectionUpdate(
    userId: number,
    sock: WASocket,
    sessionState: SessionState,
    update: Partial<ConnectionState>,
  ) {
    // Ignoramos eventos de sockets antiguos ya reemplazados
    if (this.usersSessions.get(userId)?.socket !== sock) {
      return;
    }

    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      sessionState.latestQr = qr;
      sessionState.isReady = false;
      sessionState.connectionStatus = 'DISCONNECTED';

      this.logger.log(`[Usuario ${userId}] Código QR generado con Baileys.`);
      this.whatsappGateway.emitQrCode({ userId, qr });
    }

    if (connection === 'connecting') {
      sessionState.latestQr = '';
      sessionState.isReady = false;
      sessionState.connectionStatus = 'LOADING';
      this.whatsappGateway.emitStatus({ userId, status: 'LOADING' });
    }

    if (connection === 'open') {
      sessionState.latestQr = '';
      sessionState.isReady = true;
      sessionState.connectionStatus = 'CONNECTED';
      sessionState.reconnectAttempts = 0;

      this.logger.log(
        `[Usuario ${userId}] Conexión exitosa. WhatsApp listo con Baileys.`,
      );
      this.whatsappGateway.emitStatus({ userId, status: 'CONNECTED' });
    }

    if (connection === 'close') {
      sessionState.latestQr = '';
      sessionState.isReady = false;

      if (this.isShuttingDown || sessionState.manualLogout) {
        return;
      }

      const baileys = await this.loadBaileys();
      const { DisconnectReason } = baileys;
      const statusCode = (lastDisconnect?.error as DisconnectError | undefined)
        ?.output?.statusCode;

      this.logger.warn(
        `[Usuario ${userId}] Conexión cerrada. Código: ${statusCode ?? 'desconocido'}`,
      );

      const isInvalidSession =
        statusCode === Number(DisconnectReason.loggedOut) ||
        statusCode === Number(DisconnectReason.badSession) ||
        statusCode === Number(DisconnectReason.multideviceMismatch);

      if (isInvalidSession) {
        this.logger.warn(
          `[Usuario ${userId}] Sesión cerrada o inválida desde el dispositivo. Limpiando credenciales...`,
        );
        sessionState.connectionStatus = 'DISCONNECTED';
        this.usersSessions.delete(userId);
        await this.clearSessionDir(userId);
        this.whatsappGateway.emitStatus({ userId, status: 'DISCONNECTED' });

        this.scheduleReconnect(userId, 1500);
        return;
      }

      if (statusCode === Number(DisconnectReason.connectionReplaced)) {
        this.logger.warn(
          `[Usuario ${userId}] Sesión reemplazada por otra conexión activa. No se reintentará automáticamente.`,
        );
        sessionState.connectionStatus = 'DISCONNECTED';
        this.usersSessions.delete(userId);
        this.whatsappGateway.emitStatus({ userId, status: 'DISCONNECTED' });
        return;
      }

      // Tras escanear el QR, WhatsApp exige un reinicio rápido del socket (515)
      if (statusCode === Number(DisconnectReason.restartRequired)) {
        this.logger.log(
          `[Usuario ${userId}] Reinicio requerido tras emparejamiento (515). Reconectando...`,
        );
        sessionState.connectionStatus = 'LOADING';
        this.usersSessions.delete(userId);
        this.whatsappGateway.emitStatus({ userId, status: 'LOADING' });
        this.scheduleReconnect(userId, 500);
        return;
      }

      // Desconexión transitoria de red: reconectar con espera incremental
      const nextAttempts = sessionState.reconnectAttempts + 1;
      const waitMs = Math.min(30000, 2000 * Math.pow(2, nextAttempts - 1));

      this.logger.log(
        `[Usuario ${userId}] Reintentando conexión en ${waitMs}ms (intento ${nextAttempts})...`,
      );

      sessionState.connectionStatus = 'LOADING';
      this.usersSessions.delete(userId);
      this.whatsappGateway.emitStatus({ userId, status: 'LOADING' });

      this.scheduleReconnect(userId, waitMs, nextAttempts);
    }
  }

  private scheduleReconnect(userId: number, delayMs: number, attempts = 0) {
    if (this.isShuttingDown) return;

    const existingTimer = this.reconnectTimers.get(userId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      this.reconnectTimers.delete(userId);
      if (this.isShuttingDown) return;
      if (attempts > 0) {
        this.usersSessions.set(userId, {
          socket: null,
          isReady: false,
          latestQr: '',
          connectionStatus: 'LOADING',
          reconnectAttempts: attempts,
          manualLogout: false,
        });
      }
      void this.getOrCreateClient(userId);
    }, delayMs);

    this.reconnectTimers.set(userId, timer);
  }

  private async clearSessionDir(userId: number) {
    try {
      await fs.rm(this.getSessionDir(userId), {
        recursive: true,
        force: true,
      });
    } catch (err: unknown) {
      this.logger.warn(
        `[Usuario ${userId}] No se pudo limpiar carpeta de sesión: ${this.getErrorMessage(err)}`,
      );
    }
  }

  private extractConnectedPhone(sock: WASocket | null): string | null {
    const rawId = sock?.user?.id;
    if (!rawId) return null;
    const digits = rawId.split(':')[0].split('@')[0].replace(/\D/g, '');
    return digits ? `+${digits}` : null;
  }

  getSyncStatus(userId: number) {
    const state = this.usersSessions.get(userId);
    if (!state) {
      void this.getOrCreateClient(userId);
      return {
        status: 'LOADING' as ConnectionStatus,
        qr: '',
        connectedPhone: null as string | null,
      };
    }

    const currentStatus: ConnectionStatus =
      state.connectionStatus === 'LOADING' && state.latestQr
        ? 'DISCONNECTED'
        : state.connectionStatus;

    return {
      status: currentStatus,
      qr: state.latestQr,
      connectedPhone: state.isReady
        ? this.extractConnectedPhone(state.socket)
        : null,
    };
  }

  private normalizePhoneToJid(phoneNumber: string): string {
    let cleaned = phoneNumber.replace(/\D/g, '');
    // Si es un celular peruano de 9 dígitos sin prefijo de país, agregamos 51
    if (cleaned.length === 9 && cleaned.startsWith('9')) {
      cleaned = `51${cleaned}`;
    }
    return `${cleaned}@s.whatsapp.net`;
  }

  async sendMessage(
    userId: number,
    phoneNumber: string,
    message: string,
  ): Promise<boolean> {
    const state = this.usersSessions.get(userId);
    if (!state || !state.isReady || !state.socket) {
      this.logger.warn(
        `Envío abortado: El WhatsApp del usuario ${userId} no está listo.`,
      );
      return false;
    }

    try {
      const jid = this.normalizePhoneToJid(phoneNumber);
      await state.socket.sendMessage(jid, { text: message });
      this.logger.log(
        `Mensaje enviado por el usuario ${userId} hacia: ${phoneNumber}`,
      );
      return true;
    } catch (error: unknown) {
      this.logger.error(
        `Error enviando WhatsApp desde usuario ${userId}: ${this.getErrorMessage(error)}`,
      );
      return false;
    }
  }

  async sendTestMessage(
    userId: number,
    targetPhone?: string,
  ): Promise<{ sent: boolean; to: string }> {
    const state = this.usersSessions.get(userId);
    if (!state || !state.isReady || !state.socket) {
      return { sent: false, to: '' };
    }

    const cleanedTarget = targetPhone?.trim();
    const fallbackOwnPhone = this.extractConnectedPhone(state.socket);
    const destination = cleanedTarget || fallbackOwnPhone;

    if (!destination) {
      return { sent: false, to: '' };
    }

    const text =
      '✅ ¡Prueba exitosa desde CuarTech! Tu conexión con WhatsApp está activa y lista para enviar recordatorios de alquiler.';
    const sent = await this.sendMessage(userId, destination, text);
    return { sent, to: destination };
  }

  async logoutSession(userId: number) {
    const state = this.usersSessions.get(userId);

    this.logger.warn(
      `[Usuario ${userId}] Cerrando sesión de WhatsApp solicitada desde la web...`,
    );
    this.whatsappGateway.emitStatus({ userId, status: 'LOADING' });

    const pendingTimer = this.reconnectTimers.get(userId);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.reconnectTimers.delete(userId);
    }

    if (state) {
      state.manualLogout = true;
      this.usersSessions.delete(userId);

      try {
        await state.socket?.logout().catch(() => {});
        void state.socket?.end(undefined);
      } catch (error: unknown) {
        this.logger.error(
          `Error cerrando socket de WhatsApp en logout del usuario ${userId}: ${this.getErrorMessage(error)}`,
        );
      }
    }

    await this.clearSessionDir(userId);
    this.logger.log(`[Usuario ${userId}] Sesión destruida con éxito.`);

    this.scheduleReconnect(userId, 1000);
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
