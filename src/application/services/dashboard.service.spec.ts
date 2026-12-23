import { DashboardService } from './dashboard.service';
import type { LeaseRepository } from '../../infrastructure/persistence/lease.repository';
import type { Repository } from 'typeorm';
import type { Unit } from '../../domain/entities/unit.entity';
import type { Payment } from '../../domain/entities/payment.entity';

describe('DashboardService', () => {
  let service: DashboardService;
  let leaseOrmRepo: { find: jest.Mock };
  let unitRepo: { find: jest.Mock };
  let paymentRepo: { find: jest.Mock };

  beforeEach(() => {
    leaseOrmRepo = { find: jest.fn() };
    unitRepo = { find: jest.fn() };
    paymentRepo = { find: jest.fn() };

    service = new DashboardService(
      { ormRepository: leaseOrmRepo } as unknown as LeaseRepository,
      unitRepo as unknown as Repository<Unit>,
      paymentRepo as unknown as Repository<Payment>,
    );
  });

  it('calcula días de retraso reales cruzando cambio de mes y suma historial real desde Payment', async () => {
    unitRepo.find.mockResolvedValue([
      { id: 1, status: 'ocupado' },
      { id: 2, status: 'vacio' },
    ]);

    const activePendingLease = {
      id: 10,
      startDate: '2026-01-28',
      status: 'activo',
      paymentStatus: 'pendiente',
      monthlyRent: 500,
      createdAt: new Date('2026-01-28T15:00:00.000Z'),
      tenant: {
        firstName: 'Ana',
        lastName: 'Torres',
        phoneNumber: '+51999111222',
      },
      unit: {
        unitNumber: 'C-101',
        floor: { property: { name: 'Edificio Norte' } },
      },
    };

    // Llamadas a leaseOrmRepo.find: 1) leasesActivos, 2) leasesRecientes
    leaseOrmRepo.find
      .mockResolvedValueOnce([activePendingLease])
      .mockResolvedValueOnce([activePendingLease]);

    paymentRepo.find.mockResolvedValue([
      {
        id: 1,
        periodYear: 2026,
        periodMonth: 1,
        amount: 500,
        dueDate: '2026-01-28',
        status: 'pagado',
        lease: { id: 10 },
      },
      {
        id: 2,
        periodYear: 2026,
        periodMonth: 2,
        amount: 500,
        dueDate: '2026-02-28',
        status: 'pendiente',
        lease: { id: 10 },
      },
    ]);

    // Fecha de referencia: 3 de marzo 2026 (hora Lima) -> 3 días de atraso desde el 28 de febrero
    const summary = await service.getSummary(
      1,
      new Date('2026-03-03T15:00:00.000Z'),
    );

    expect(summary.kpis.totalUnits).toBe(2);
    expect(summary.kpis.occupiedUnits).toBe(1);
    expect(summary.kpis.occupancyPercentage).toBe(50);

    expect(summary.criticalAlerts).toHaveLength(1);
    expect(summary.criticalAlerts[0].daysDelayed).toBe(3);

    expect(summary.monthlyRevenueHistory).toEqual([
      { monthName: 'Ene 26', amount: 500 },
    ]);
  });
});
