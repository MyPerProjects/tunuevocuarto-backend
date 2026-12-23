import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LeaseRepository } from '../../infrastructure/persistence/lease.repository';
import { Payment } from '../../domain/entities/payment.entity';
import { WhatsappService } from './whatsapp.service';
import { WhatsappTemplatesHelper } from '../helpers/whatsapp-template.helper';

@Injectable()
export class LeaseTaskService {
  private readonly logger = new Logger(LeaseTaskService.name);

  constructor(
    private readonly leaseRepo: LeaseRepository,
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
    private readonly whatsappService: WhatsappService,
  ) {}

  getLimaTodayParts(referenceDate: Date = new Date()): {
    year: number;
    month: number;
    day: number;
  } {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(referenceDate);

    const [year, month, day] = formatted.split('-').map((n) => parseInt(n, 10));
    return { year, month, day };
  }

  private parseStartDateParts(
    startDate: Date | string,
  ): { year: number; month: number; day: number } | null {
    if (typeof startDate === 'string') {
      const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate);
      if (match) {
        return {
          year: parseInt(match[1], 10),
          month: parseInt(match[2], 10),
          day: parseInt(match[3], 10),
        };
      }
    }

    const parsed = new Date(startDate);
    if (Number.isNaN(parsed.getTime())) return null;

    return {
      year: parsed.getUTCFullYear(),
      month: parsed.getUTCMonth() + 1,
      day: parsed.getUTCDate(),
    };
  }

  protected randomAntiBanDelay(): Promise<void> {
    const ms = 3000 + Math.floor(Math.random() * 3000); // 3 a 6 segundos
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  @Cron('0 3 * * *', {
    timeZone: 'America/Lima',
  })
  async handleDailyPaymentCheck(referenceDate: Date = new Date()) {
    this.logger.log(
      'Iniciando verificación automatizada de ciclos de pago mensuales...',
    );

    try {
      const activeLeases = await this.leaseRepo.ormRepository.find({
        where: { status: 'activo' },
        relations: [
          'tenant',
          'unit',
          'unit.floor',
          'unit.floor.property',
          'unit.floor.property.owner',
        ],
      });

      const {
        year: todayYear,
        month: todayMonth,
        day: todayDay,
      } = this.getLimaTodayParts(referenceDate);
      const daysInCurrentMonth = new Date(
        Date.UTC(todayYear, todayMonth, 0),
      ).getUTCDate();
      const todayYmd = `${todayYear}-${String(todayMonth).padStart(2, '0')}-${String(todayDay).padStart(2, '0')}`;

      this.logger.log(
        `Fecha Lima: ${todayYmd} (días del mes: ${daysInCurrentMonth}). Contratos activos: ${activeLeases.length}`,
      );

      let messagesSent = 0;

      for (const lease of activeLeases) {
        if (!lease.startDate) continue;

        const owner = lease.unit?.floor?.property?.owner;
        if (!owner) continue;

        const startParts = this.parseStartDateParts(lease.startDate);
        if (!startParts) continue;

        // No cobrar en el mismo mes de inicio del contrato ni en fechas futuras
        const isBeforeCurrentMonth =
          startParts.year < todayYear ||
          (startParts.year === todayYear && startParts.month < todayMonth);
        if (!isBeforeCurrentMonth) continue;

        // Ajuste para meses más cortos (ej. contrato día 31 se cobra el 28/29 en febrero o 30 en abril)
        const effectiveBillingDay = Math.min(
          startParts.day,
          daysInCurrentMonth,
        );

        if (effectiveBillingDay !== todayDay) continue;

        const existingMonthPayment = await this.paymentRepo.findOne({
          where: {
            lease: { id: lease.id },
            periodYear: todayYear,
            periodMonth: todayMonth,
          },
        });

        // Si ya existe un pago registrado para este mes (ya sea pagado por adelantado o ya cobrado), no duplicamos
        if (existingMonthPayment) continue;

        this.logger.log(
          `Vencimiento detectado para contrato ID ${lease.id}: ${lease.tenant?.firstName} (Cuarto ${lease.unit?.unitNumber}).`,
        );

        // 1. Siempre registramos la deuda del mes y marcamos pendiente, aunque WhatsApp esté desconectado
        const newPayment = this.paymentRepo.create({
          lease,
          periodYear: todayYear,
          periodMonth: todayMonth,
          amount: Number(lease.monthlyRent),
          dueDate: todayYmd,
          status: 'pendiente',
          paidAt: null,
        });
        await this.paymentRepo.save(newPayment);

        if (lease.paymentStatus !== 'pendiente') {
          lease.paymentStatus = 'pendiente';
          await this.leaseRepo.ormRepository.save(lease);
        }

        // 2. Intentamos notificar por WhatsApp si el canal del dueño está conectado
        const syncStatus = this.whatsappService.getSyncStatus(owner.id);
        if (syncStatus.status !== 'CONNECTED') {
          this.logger.warn(
            `Contrato ID ${lease.id} marcado como pendiente, pero WhatsApp del dueño ${owner.id} no está conectado (estado: ${syncStatus.status}).`,
          );
          continue;
        }

        if (lease.tenant?.phoneNumber) {
          if (messagesSent > 0) {
            await this.randomAntiBanDelay();
          }

          const message = WhatsappTemplatesHelper.getPendingPaymentMessage({
            tenantName: lease.tenant.firstName,
            unitNumber: lease.unit?.unitNumber || 'N/A',
            monthlyRent: Number(lease.monthlyRent),
            yapeNumber: owner.yapeNumber || '',
            bcpAccount: owner.bcpAccount || '',
            isAutomaticCron: true,
          });

          const sent = await this.whatsappService.sendMessage(
            owner.id,
            lease.tenant.phoneNumber,
            message,
          );
          if (sent) {
            messagesSent++;
          }
        }
      }

      this.logger.log(
        `Proceso de verificación diario finalizado. Recordatorios enviados: ${messagesSent}.`,
      );
    } catch (error) {
      this.logger.error(
        'Error crítico en el proceso de notificación automática del Cron:',
        error,
      );
    }
  }
}
