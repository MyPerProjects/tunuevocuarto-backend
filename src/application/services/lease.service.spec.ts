import { BadRequestException } from '@nestjs/common';
import { LeaseService } from './lease.service';
import type { LeaseRepository } from '../../infrastructure/persistence/lease.repository';
import type { DataSource, Repository } from 'typeorm';
import type { Payment } from '../../domain/entities/payment.entity';
import type { WhatsappService } from './whatsapp.service';
import { Unit } from '../../domain/entities/unit.entity';
import { Tenant } from '../../domain/entities/tenant.entity';
import { Lease } from '../../domain/entities/lease.entity';

describe('LeaseService', () => {
  let service: LeaseService;
  let mockManager: {
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    remove: jest.Mock;
    find: jest.Mock;
  };
  let dataSource: { transaction: jest.Mock };

  beforeEach(() => {
    mockManager = {
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((_entity, data: unknown) => data),
      save: jest
        .fn()
        .mockImplementation((_entity, data: Record<string, unknown>) =>
          Promise.resolve({ id: 1, ...data }),
        ),
      remove: jest.fn().mockResolvedValue(undefined),
      find: jest.fn().mockResolvedValue([]),
    };

    dataSource = {
      transaction: jest
        .fn()
        .mockImplementation((cb: (m: typeof mockManager) => unknown) =>
          cb(mockManager),
        ),
    };

    service = new LeaseService(
      { ormRepository: {} } as unknown as LeaseRepository,
      {} as unknown as Repository<Payment>,
      dataSource as unknown as DataSource,
      { sendMessage: jest.fn() } as unknown as WhatsappService,
    );
  });

  it('impide crear un segundo contrato activo para el mismo inquilino', async () => {
    mockManager.findOne.mockImplementation((entity) => {
      if (entity === Unit) return Promise.resolve({ id: 5, status: 'vacio' });
      if (entity === Tenant) return Promise.resolve({ id: 10 });
      if (entity === Lease)
        return Promise.resolve({ id: 99, status: 'activo' });
      return Promise.resolve(null);
    });

    await expect(
      service.createLease(
        {
          tenantId: 10,
          unitId: 5,
          startDate: new Date('2026-04-01'),
          monthlyRent: 500,
        },
        1,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('crea el contrato, ocupa el cuarto y registra el pago inicial dentro de una transacción', async () => {
    const unit = { id: 5, status: 'vacio' };
    const tenant = { id: 10 };

    mockManager.findOne.mockImplementation((entity) => {
      if (entity === Unit) return Promise.resolve(unit);
      if (entity === Tenant) return Promise.resolve(tenant);
      if (entity === Lease) return Promise.resolve(null);
      return Promise.resolve(null);
    });

    await service.createLease(
      {
        tenantId: 10,
        unitId: 5,
        startDate: '2026-04-10' as unknown as Date,
        monthlyRent: 550,
      },
      1,
    );

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(unit.status).toBe('ocupado');
    // Unit + Lease + Payment inicial
    expect(mockManager.save).toHaveBeenCalledTimes(3);
  });

  it('calcula correctamente la próxima fecha de pago para día 31 pasando a febrero', () => {
    const nextDate = service.calculateNextPaymentDate(
      '2026-01-31',
      new Date('2026-01-31T15:00:00.000Z'),
    );

    expect(nextDate).toContain('28');
    expect(nextDate.toLowerCase()).toContain('febrero');
    expect(nextDate).toContain('2026');
  });

  it('calcula correctamente el cambio de año de diciembre a enero', () => {
    const nextDate = service.calculateNextPaymentDate(
      '2026-05-15',
      new Date('2026-12-15T15:00:00.000Z'),
    );

    expect(nextDate).toContain('15');
    expect(nextDate.toLowerCase()).toContain('enero');
    expect(nextDate).toContain('2027');
  });
});
