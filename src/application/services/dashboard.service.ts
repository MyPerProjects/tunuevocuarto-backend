import { Injectable, Logger } from '@nestjs/common';
import { LeaseRepository } from '../../infrastructure/persistence/lease.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Unit } from '../../domain/entities/unit.entity';
import { Payment } from '../../domain/entities/payment.entity';
import {
  DashboardSummaryDto,
  KpiSummaryDto,
  CriticalAlertDto,
  RecentActivityDto,
  MonthlyRevenueDto,
} from '../../infrastructure/dtos/dashboard-summary.dto';

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    private readonly leaseRepo: LeaseRepository,
    @InjectRepository(Unit)
    private readonly unitRepo: Repository<Unit>,
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
  ) {}

  private getLimaTodayParts(referenceDate: Date = new Date()): {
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

  private parseYmdToUtc(dateInput: Date | string): number {
    if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateInput)) {
      const y = parseInt(dateInput.slice(0, 4), 10);
      const m = parseInt(dateInput.slice(5, 7), 10) - 1;
      const d = parseInt(dateInput.slice(8, 10), 10);
      return Date.UTC(y, m, d);
    }
    const dt = new Date(dateInput);
    return Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
  }

  private extractDayFromDate(dateInput: Date | string): number {
    if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateInput)) {
      return parseInt(dateInput.slice(8, 10), 10);
    }
    return new Date(dateInput).getUTCDate();
  }

  async getSummary(
    userId: number,
    referenceDate: Date = new Date(),
  ): Promise<DashboardSummaryDto> {
    this.logger.log(
      `Generando estadísticas reales del Dashboard para el usuario ${userId}...`,
    );

    const {
      year: currentYear,
      month: currentMonthOneBased,
      day: currentDay,
    } = this.getLimaTodayParts(referenceDate);
    const currentMonthIndex = currentMonthOneBased - 1;
    const hoyUtc = Date.UTC(currentYear, currentMonthIndex, currentDay);

    const totalUnitsElements = await this.unitRepo.find({
      where: { floor: { property: { owner: { id: userId } } } },
    });

    const totalUnits = totalUnitsElements.length;
    const occupiedUnits = totalUnitsElements.filter(
      (u) => u.status === 'ocupado',
    ).length;
    const availableUnits = totalUnitsElements.filter(
      (u) => u.status === 'vacio',
    ).length;
    const maintenanceUnits = totalUnitsElements.filter(
      (u) => u.status === 'mantenimiento',
    ).length;

    const occupancyPercentage =
      totalUnits > 0 ? (occupiedUnits / totalUnits) * 100 : 0;

    const leasesActivos = await this.leaseRepo.ormRepository.find({
      where: {
        status: 'activo',
        unit: { floor: { property: { owner: { id: userId } } } },
      },
      relations: ['tenant', 'unit', 'unit.floor', 'unit.floor.property'],
    });

    const ownerPayments = await this.paymentRepo.find({
      where: {
        lease: { unit: { floor: { property: { owner: { id: userId } } } } },
      },
      relations: ['lease'],
      order: { periodYear: 'ASC', periodMonth: 'ASC' },
    });

    // Mapa de pagos pendientes por contrato (del más antiguo al más reciente)
    const oldestPendingDueByLease = new Map<number, string>();
    const leasesWithPendingPaymentRow = new Set<number>();

    for (const payment of ownerPayments) {
      const leaseId = payment.lease?.id;
      if (!leaseId) continue;

      if (payment.status === 'pendiente') {
        leasesWithPendingPaymentRow.add(leaseId);
        if (!oldestPendingDueByLease.has(leaseId)) {
          oldestPendingDueByLease.set(leaseId, payment.dueDate);
        }
      }
    }

    let collectedRevenueThisMonth = 0;
    let pendingRevenueThisMonth = 0;

    // 1. Recaudación real de este mes (pagos confirmados) + deuda total acumulada pendiente
    const countedCurrentMonthPaidLeaseIds = new Set<number>();
    for (const payment of ownerPayments) {
      if (
        payment.status === 'pagado' &&
        payment.periodYear === currentYear &&
        payment.periodMonth === currentMonthOneBased
      ) {
        if (payment.lease?.id) {
          countedCurrentMonthPaidLeaseIds.add(payment.lease.id);
        }
        collectedRevenueThisMonth += Number(payment.amount);
      } else if (payment.status === 'pendiente') {
        pendingRevenueThisMonth += Number(payment.amount);
      }
    }

    // 2. Compatibilidad con contratos antiguos que aún no tienen fila en payments
    for (const lease of leasesActivos) {
      if (
        lease.paymentStatus === 'al_dia' &&
        !countedCurrentMonthPaidLeaseIds.has(lease.id)
      ) {
        collectedRevenueThisMonth += Number(lease.monthlyRent);
      } else if (
        lease.paymentStatus === 'pendiente' &&
        !leasesWithPendingPaymentRow.has(lease.id)
      ) {
        pendingRevenueThisMonth += Number(lease.monthlyRent);
      }
    }

    const kpis: KpiSummaryDto = {
      totalUnits,
      occupiedUnits,
      availableUnits,
      maintenanceUnits,
      occupancyPercentage: Math.round(occupancyPercentage * 10) / 10,
      collectedRevenueThisMonth,
      pendingRevenueThisMonth,
      activeTenantsCount: occupiedUnits,
    };

    const criticalAlerts: CriticalAlertDto[] = [];
    const daysInCurrentMonth = new Date(
      Date.UTC(currentYear, currentMonthIndex + 1, 0),
    ).getUTCDate();

    leasesActivos.forEach((lease) => {
      if (lease.paymentStatus === 'pendiente' && lease.startDate) {
        let dueUtc: number;
        const recordedDueDate = oldestPendingDueByLease.get(lease.id);

        if (recordedDueDate) {
          dueUtc = this.parseYmdToUtc(recordedDueDate);
        } else {
          const diaPactado = this.extractDayFromDate(lease.startDate);
          const diaVencimientoEsteMes = Math.min(
            diaPactado,
            daysInCurrentMonth,
          );

          if (diaVencimientoEsteMes <= currentDay) {
            dueUtc = Date.UTC(
              currentYear,
              currentMonthIndex,
              diaVencimientoEsteMes,
            );
          } else {
            const prevMonthIndex =
              currentMonthIndex === 0 ? 11 : currentMonthIndex - 1;
            const prevYear =
              currentMonthIndex === 0 ? currentYear - 1 : currentYear;
            const daysInPrevMonth = new Date(
              Date.UTC(prevYear, prevMonthIndex + 1, 0),
            ).getUTCDate();
            const diaVencimientoPrev = Math.min(diaPactado, daysInPrevMonth);
            dueUtc = Date.UTC(prevYear, prevMonthIndex, diaVencimientoPrev);
          }
        }

        const daysDelayed = Math.max(
          0,
          Math.floor((hoyUtc - dueUtc) / (1000 * 60 * 60 * 24)),
        );

        criticalAlerts.push({
          leaseId: lease.id,
          tenantName:
            `${lease.tenant?.firstName || ''} ${lease.tenant?.lastName || ''}`.trim(),
          tenantPhone: lease.tenant?.phoneNumber || '',
          unitNumber: lease.unit?.unitNumber || 'N/A',
          propertyName: lease.unit?.floor?.property?.name || 'Inmueble',
          monthlyRent: Number(lease.monthlyRent),
          daysDelayed,
        });
      }
    });

    criticalAlerts.sort((a, b) => b.daysDelayed - a.daysDelayed);

    const monthNames = [
      'Ene',
      'Feb',
      'Mar',
      'Abr',
      'May',
      'Jun',
      'Jul',
      'Ago',
      'Set',
      'Oct',
      'Nov',
      'Dic',
    ];

    const paidPayments = ownerPayments.filter((p) => p.status === 'pagado');
    const monthlyRevenueHistory: MonthlyRevenueDto[] = [];

    if (paidPayments.length > 0) {
      // Historial 100% real basado en pagos confirmados mes a mes, ordenado cronológicamente
      const revenueByPeriod = new Map<string, { label: string; sum: number }>();

      for (const payment of paidPayments) {
        const key = `${payment.periodYear}-${String(payment.periodMonth).padStart(2, '0')}`;
        const label = `${monthNames[payment.periodMonth - 1]} ${String(payment.periodYear).slice(2)}`;
        const entry = revenueByPeriod.get(key) || { label, sum: 0 };
        entry.sum += Number(payment.amount);
        revenueByPeriod.set(key, entry);
      }

      Array.from(revenueByPeriod.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-12)
        .forEach(([, entry]) => {
          monthlyRevenueHistory.push({
            monthName: entry.label,
            amount: Math.round(entry.sum),
          });
        });
    } else {
      // Respaldo para datos heredados previos a la creación de la tabla payments
      const todosLosLeases = await this.leaseRepo.ormRepository.find({
        where: { unit: { floor: { property: { owner: { id: userId } } } } },
        order: { createdAt: 'ASC' },
      });

      const revenueMap = new Map<string, number>();
      todosLosLeases.forEach((lease) => {
        if (lease.createdAt) {
          const leaseDate = new Date(lease.createdAt);
          const mName = `${monthNames[leaseDate.getMonth()]} ${leaseDate.getFullYear().toString().substring(2)}`;
          if (
            lease.paymentStatus === 'al_dia' ||
            lease.status === 'finalizado'
          ) {
            revenueMap.set(
              mName,
              (revenueMap.get(mName) || 0) + Number(lease.monthlyRent),
            );
          }
        }
      });

      revenueMap.forEach((amount, monthName) => {
        monthlyRevenueHistory.push({ monthName, amount: Math.round(amount) });
      });
    }

    if (monthlyRevenueHistory.length === 0) {
      const currentMonthName = `${monthNames[currentMonthIndex]} ${currentYear.toString().substring(2)}`;
      monthlyRevenueHistory.push({
        monthName: currentMonthName,
        amount: Math.round(collectedRevenueThisMonth),
      });
    }

    const leasesRecientes = await this.leaseRepo.ormRepository.find({
      where: { unit: { floor: { property: { owner: { id: userId } } } } },
      relations: ['tenant', 'unit', 'unit.floor', 'unit.floor.property'],
      order: { createdAt: 'DESC' },
      take: 10,
    });

    const recentActivity: RecentActivityDto[] = leasesRecientes.map((lease) => {
      const isFinalizado = lease.status === 'finalizado';
      return {
        type: isFinalizado ? 'CHECK_OUT' : 'CHECK_IN',
        tenantName:
          `${lease.tenant?.firstName || ''} ${lease.tenant?.lastName || ''}`.trim(),
        unitNumber: lease.unit?.unitNumber || 'N/A',
        propertyName: lease.unit?.floor?.property?.name || 'Inmueble',
        date:
          isFinalizado && lease.terminatedAt
            ? new Date(lease.terminatedAt)
            : new Date(lease.createdAt || lease.startDate),
      };
    });

    return {
      kpis,
      monthlyRevenueHistory,
      criticalAlerts: criticalAlerts.slice(0, 5),
      recentActivity: recentActivity.slice(0, 6),
    };
  }
}
