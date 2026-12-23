import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { LeaseRepository } from '../../infrastructure/persistence/lease.repository';
import { Lease } from '../../domain/entities/lease.entity';
import { Tenant } from '../../domain/entities/tenant.entity';
import { Unit } from '../../domain/entities/unit.entity';
import { Payment } from '../../domain/entities/payment.entity';
import { CreateLeaseDto } from '../../infrastructure/dtos/create-lease.dto';
import { WhatsappService } from './whatsapp.service';
import { WhatsappTemplatesHelper } from '../helpers/whatsapp-template.helper';

@Injectable()
export class LeaseService {
  constructor(
    private readonly leaseRepo: LeaseRepository,
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
    private readonly dataSource: DataSource,
    private readonly whatsappService: WhatsappService,
  ) {}

  private getLimaTodayParts(): { year: number; month: number; day: number } {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const [year, month, day] = formatted.split('-').map((n) => parseInt(n, 10));
    return { year, month, day };
  }

  private parseDateParts(dateInput: Date | string): {
    year: number;
    month: number;
    day: number;
  } {
    if (typeof dateInput === 'string') {
      const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateInput);
      if (match) {
        return {
          year: parseInt(match[1], 10),
          month: parseInt(match[2], 10),
          day: parseInt(match[3], 10),
        };
      }
    }

    const parsed = new Date(dateInput);
    return {
      year: parsed.getUTCFullYear(),
      month: parsed.getUTCMonth() + 1,
      day: parsed.getUTCDate(),
    };
  }

  private formatYmd(year: number, month: number, day: number): string {
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  async createLease(dto: CreateLeaseDto, userId: number): Promise<Lease> {
    return await this.dataSource.transaction(async (manager) => {
      const unit = await manager.findOne(Unit, {
        where: {
          id: dto.unitId,
          floor: { property: { owner: { id: userId } } },
        },
      });

      if (!unit || unit.status !== 'vacio') {
        throw new BadRequestException(
          'Unidad no disponible, en mantenimiento o no te pertenece',
        );
      }

      const tenant = await manager.findOne(Tenant, {
        where: { id: dto.tenantId, owner: { id: userId } },
      });

      if (!tenant) {
        throw new NotFoundException('Inquilino no encontrado en tus registros');
      }

      const existingActiveLease = await manager.findOne(Lease, {
        where: { tenant: { id: tenant.id }, status: 'activo' },
      });

      if (existingActiveLease) {
        throw new BadRequestException(
          'Este inquilino ya tiene un contrato activo actualmente',
        );
      }

      const lease = manager.create(Lease, {
        startDate: dto.startDate,
        monthlyRent: dto.monthlyRent,
        tenant,
        unit,
        status: 'activo',
        paymentStatus: 'al_dia',
      });

      unit.status = 'ocupado';
      await manager.save(Unit, unit);
      const savedLease = await manager.save(Lease, lease);

      // Registramos el pago inicial del mes de ingreso para el historial financiero real
      const startParts = this.parseDateParts(dto.startDate);
      const initialPayment = manager.create(Payment, {
        lease: savedLease,
        periodYear: startParts.year,
        periodMonth: startParts.month,
        amount: dto.monthlyRent,
        dueDate: this.formatYmd(
          startParts.year,
          startParts.month,
          startParts.day,
        ),
        status: 'pagado',
        paidAt: new Date(),
      });
      await manager.save(Payment, initialPayment);

      return savedLease;
    });
  }

  async findAllLeases(
    userId: number,
    propertyId?: number,
    status?: string,
    paymentStatus?: string,
  ): Promise<Lease[]> {
    const queryBuilder = this.leaseRepo.ormRepository
      .createQueryBuilder('lease')
      .leftJoinAndSelect('lease.tenant', 'tenant')
      .leftJoinAndSelect('lease.unit', 'unit')
      .leftJoinAndSelect('unit.floor', 'floor')
      .leftJoinAndSelect('floor.property', 'property')
      .leftJoinAndSelect('property.owner', 'owner')
      .where('owner.id = :userId', { userId });

    if (propertyId) {
      queryBuilder.andWhere('property.id = :propertyId', { propertyId });
    }

    if (status) {
      queryBuilder.andWhere('lease.status = :status', { status });
    }

    if (paymentStatus) {
      queryBuilder.andWhere('lease.paymentStatus = :paymentStatus', {
        paymentStatus,
      });
    }

    queryBuilder.orderBy('lease.createdAt', 'DESC');
    return await queryBuilder.getMany();
  }

  async getLeasePayments(leaseId: number, userId: number): Promise<Payment[]> {
    const lease = await this.leaseRepo.ormRepository.findOne({
      where: {
        id: leaseId,
        unit: { floor: { property: { owner: { id: userId } } } },
      },
    });

    if (!lease) {
      throw new NotFoundException('Contrato no encontrado o no autorizado');
    }

    return await this.paymentRepo.find({
      where: { lease: { id: leaseId } },
      order: { periodYear: 'DESC', periodMonth: 'DESC' },
    });
  }

  async updatePaymentStatus(
    leaseId: number,
    status: 'al_dia' | 'pendiente',
    userId: number,
  ): Promise<Lease> {
    const { updatedLease, previousStatus } = await this.dataSource.transaction(
      async (manager) => {
        const lease = await manager.findOne(Lease, {
          where: {
            id: leaseId,
            unit: { floor: { property: { owner: { id: userId } } } },
          },
          relations: [
            'tenant',
            'unit',
            'unit.floor',
            'unit.floor.property',
            'unit.floor.property.owner',
          ],
        });

        if (!lease) {
          throw new NotFoundException('Contrato no encontrado o no autorizado');
        }
        if (lease.status === 'finalizado') {
          throw new BadRequestException('Contrato ya se encuentra finalizado');
        }

        const prevStatus = lease.paymentStatus;
        lease.paymentStatus = status;
        const saved = await manager.save(Lease, lease);

        const today = this.getLimaTodayParts();
        const startParts = this.parseDateParts(lease.startDate);
        const daysInCurrentMonth = new Date(
          Date.UTC(today.year, today.month, 0),
        ).getUTCDate();
        const effectiveDueDay = Math.min(startParts.day, daysInCurrentMonth);
        const currentDueDate = this.formatYmd(
          today.year,
          today.month,
          effectiveDueDay,
        );

        if (status === 'pendiente') {
          const existingCurrent = await manager.findOne(Payment, {
            where: {
              lease: { id: lease.id },
              periodYear: today.year,
              periodMonth: today.month,
            },
          });

          if (existingCurrent) {
            existingCurrent.status = 'pendiente';
            existingCurrent.paidAt = null;
            existingCurrent.amount = Number(lease.monthlyRent);
            await manager.save(Payment, existingCurrent);
          } else {
            const newPending = manager.create(Payment, {
              lease: saved,
              periodYear: today.year,
              periodMonth: today.month,
              amount: Number(lease.monthlyRent),
              dueDate: currentDueDate,
              status: 'pendiente',
              paidAt: null,
            });
            await manager.save(Payment, newPending);
          }
        } else if (status === 'al_dia') {
          const pendingPayments = await manager.find(Payment, {
            where: { lease: { id: lease.id }, status: 'pendiente' },
          });

          const now = new Date();
          if (pendingPayments.length > 0) {
            for (const pending of pendingPayments) {
              pending.status = 'pagado';
              pending.paidAt = now;
            }
            await manager.save(Payment, pendingPayments);
          } else {
            // Para contratos anteriores a la tabla payments, registramos el pago del mes actual
            const existingCurrent = await manager.findOne(Payment, {
              where: {
                lease: { id: lease.id },
                periodYear: today.year,
                periodMonth: today.month,
              },
            });
            if (!existingCurrent) {
              const paidCurrent = manager.create(Payment, {
                lease: saved,
                periodYear: today.year,
                periodMonth: today.month,
                amount: Number(lease.monthlyRent),
                dueDate: currentDueDate,
                status: 'pagado',
                paidAt: now,
              });
              await manager.save(Payment, paidCurrent);
            }
          }
        }

        return { updatedLease: saved, previousStatus: prevStatus };
      },
    );

    const owner = updatedLease.unit.floor.property.owner;
    const ownerId = owner.id;

    if (previousStatus !== 'pendiente' && status === 'pendiente') {
      const msg = WhatsappTemplatesHelper.getPendingPaymentMessage({
        tenantName: updatedLease.tenant.firstName,
        unitNumber: updatedLease.unit.unitNumber,
        monthlyRent: Number(updatedLease.monthlyRent),
        yapeNumber: owner?.yapeNumber || '',
        bcpAccount: owner?.bcpAccount || '',
        isAutomaticCron: false,
      });

      await this.whatsappService.sendMessage(
        ownerId,
        updatedLease.tenant.phoneNumber,
        msg,
      );
    }

    if (previousStatus === 'pendiente' && status === 'al_dia') {
      const nextDateStr = this.calculateNextPaymentDate(updatedLease.startDate);

      const msg = WhatsappTemplatesHelper.getPaymentSuccessMessage({
        tenantName: updatedLease.tenant.firstName,
        unitNumber: updatedLease.unit.unitNumber,
        nextPaymentDate: nextDateStr,
      });

      await this.whatsappService.sendMessage(
        ownerId,
        updatedLease.tenant.phoneNumber,
        msg,
      );
    }

    return updatedLease;
  }

  calculateNextPaymentDate(
    startDateInput: Date | string,
    referenceDate: Date = new Date(),
  ): string {
    const limaFormatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(referenceDate);
    const [currentYear, currentMonth] = limaFormatted
      .split('-')
      .map((n) => parseInt(n, 10));

    const diaPactado = this.parseDateParts(startDateInput).day;

    let proximoMesIndex = currentMonth; // 1..12 -> 12 pasa a enero (0) del año siguiente
    let anioCorrespondiente = currentYear;

    if (proximoMesIndex > 11) {
      proximoMesIndex = 0;
      anioCorrespondiente++;
    }

    const ultimoDiaDelProximoMes = new Date(
      Date.UTC(anioCorrespondiente, proximoMesIndex + 1, 0),
    ).getUTCDate();
    const diaFinalCalculado = Math.min(diaPactado, ultimoDiaDelProximoMes);

    const proximaFechaPago = new Date(
      Date.UTC(anioCorrespondiente, proximoMesIndex, diaFinalCalculado, 12, 0),
    );

    return proximaFechaPago.toLocaleDateString('es-PE', {
      timeZone: 'America/Lima',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  async sendPaymentReminder(
    leaseId: number,
    userId: number,
  ): Promise<{ sent: boolean; message: string }> {
    const lease = await this.leaseRepo.ormRepository.findOne({
      where: {
        id: leaseId,
        unit: { floor: { property: { owner: { id: userId } } } },
      },
      relations: [
        'tenant',
        'unit',
        'unit.floor',
        'unit.floor.property',
        'unit.floor.property.owner',
      ],
    });

    if (!lease) {
      throw new NotFoundException('Contrato no encontrado o no autorizado');
    }
    if (lease.status !== 'activo') {
      throw new BadRequestException(
        'Solo se pueden enviar recordatorios a contratos activos',
      );
    }
    if (lease.paymentStatus !== 'pendiente') {
      throw new BadRequestException(
        'Este contrato figura como al día; no tiene pagos pendientes por recordar',
      );
    }

    const owner = lease.unit.floor.property.owner;
    const syncStatus = this.whatsappService.getSyncStatus(owner.id);
    if (syncStatus.status !== 'CONNECTED') {
      throw new BadRequestException(
        'Tu WhatsApp no está conectado. Vincúlalo primero en la sección WhatsApp.',
      );
    }

    const msg = WhatsappTemplatesHelper.getPendingPaymentMessage({
      tenantName: lease.tenant.firstName,
      unitNumber: lease.unit.unitNumber,
      monthlyRent: Number(lease.monthlyRent),
      yapeNumber: owner?.yapeNumber || '',
      bcpAccount: owner?.bcpAccount || '',
      isAutomaticCron: false,
    });

    const sent = await this.whatsappService.sendMessage(
      owner.id,
      lease.tenant.phoneNumber,
      msg,
    );

    if (!sent) {
      throw new BadRequestException(
        'Ocurrió un problema enviando el mensaje por WhatsApp. Intenta nuevamente.',
      );
    }

    return {
      sent: true,
      message: `Recordatorio enviado por WhatsApp a ${lease.tenant.firstName}`,
    };
  }

  async terminateLease(leaseId: number, userId: number): Promise<Lease> {
    return await this.dataSource.transaction(async (manager) => {
      const lease = await manager.findOne(Lease, {
        where: {
          id: leaseId,
          unit: { floor: { property: { owner: { id: userId } } } },
        },
        relations: ['unit'],
      });

      if (!lease || lease.status === 'finalizado') {
        throw new BadRequestException('Contrato no válido o ya cerrado');
      }

      lease.status = 'finalizado';
      lease.terminatedAt = new Date();
      if (lease.unit) {
        lease.unit.status = 'vacio';
        await manager.save(Unit, lease.unit);
      }
      return await manager.save(Lease, lease);
    });
  }

  async deleteLease(leaseId: number, userId: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const lease = await manager.findOne(Lease, {
        where: {
          id: leaseId,
          unit: { floor: { property: { owner: { id: userId } } } },
        },
        relations: ['unit'],
      });

      if (!lease) {
        throw new NotFoundException('Contrato no encontrado o no autorizado');
      }

      if (lease.status === 'activo' && lease.unit) {
        lease.unit.status = 'vacio';
        await manager.save(Unit, lease.unit);
      }

      await manager.remove(Lease, lease);
    });
  }
}
