import { LeaseTaskService } from './lease-task.service';
import type { LeaseRepository } from '../../infrastructure/persistence/lease.repository';
import type { Repository } from 'typeorm';
import type { Payment } from '../../domain/entities/payment.entity';
import type { WhatsappService } from './whatsapp.service';

class TestableLeaseTaskService extends LeaseTaskService {
  protected override randomAntiBanDelay(): Promise<void> {
    return Promise.resolve();
  }
}

function buildMockLease(overrides: Partial<any> = {}) {
  return {
    id: 1,
    startDate: '2026-01-31',
    status: 'activo',
    paymentStatus: 'al_dia',
    monthlyRent: 450,
    tenant: {
      id: 10,
      firstName: 'Carlos',
      lastName: 'Pérez',
      phoneNumber: '+51987654321',
    },
    unit: {
      id: 20,
      unitNumber: 'C-101',
      floor: {
        id: 30,
        property: {
          id: 40,
          name: 'Edificio Central',
          owner: {
            id: 7,
            yapeNumber: '999888777',
            bcpAccount: '19112345678901',
          },
        },
      },
    },
    ...overrides,
  };
}

describe('LeaseTaskService (Cron diario de cobros)', () => {
  let service: TestableLeaseTaskService;
  let leaseOrmRepo: { find: jest.Mock; save: jest.Mock };
  let paymentRepo: { findOne: jest.Mock; create: jest.Mock; save: jest.Mock };
  let whatsappService: { getSyncStatus: jest.Mock; sendMessage: jest.Mock };

  beforeEach(() => {
    leaseOrmRepo = {
      find: jest.fn(),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };
    paymentRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((data: unknown) => data),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };
    whatsappService = {
      getSyncStatus: jest.fn().mockReturnValue({ status: 'CONNECTED', qr: '' }),
      sendMessage: jest.fn().mockResolvedValue(true),
    };

    service = new TestableLeaseTaskService(
      { ormRepository: leaseOrmRepo } as unknown as LeaseRepository,
      paymentRepo as unknown as Repository<Payment>,
      whatsappService as unknown as WhatsappService,
    );
  });

  it('cobra un contrato del día 31 el 28 de febrero (ajuste por mes corto)', async () => {
    const lease = buildMockLease({ startDate: '2026-01-31' });
    leaseOrmRepo.find.mockResolvedValue([lease]);

    // 28 de febrero 2026 a las 03:00 AM hora Lima (08:00 UTC)
    await service.handleDailyPaymentCheck(new Date('2026-02-28T08:00:00.000Z'));

    expect(paymentRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        periodYear: 2026,
        periodMonth: 2,
        dueDate: '2026-02-28',
        status: 'pendiente',
        amount: 450,
      }),
    );
    expect(lease.paymentStatus).toBe('pendiente');
    expect(leaseOrmRepo.save).toHaveBeenCalledWith(lease);
    expect(whatsappService.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('marca el contrato como pendiente y crea Payment aunque WhatsApp esté desconectado', async () => {
    const lease = buildMockLease({ startDate: '2026-01-15' });
    leaseOrmRepo.find.mockResolvedValue([lease]);
    whatsappService.getSyncStatus.mockReturnValue({
      status: 'DISCONNECTED',
      qr: '',
    });

    await service.handleDailyPaymentCheck(new Date('2026-03-15T08:00:00.000Z'));

    expect(paymentRepo.save).toHaveBeenCalledTimes(1);
    expect(lease.paymentStatus).toBe('pendiente');
    expect(leaseOrmRepo.save).toHaveBeenCalledWith(lease);
    expect(whatsappService.sendMessage).not.toHaveBeenCalled();
  });

  it('no cobra un contrato en el mismo mes en que fue creado', async () => {
    const lease = buildMockLease({ startDate: '2026-03-15' });
    leaseOrmRepo.find.mockResolvedValue([lease]);

    await service.handleDailyPaymentCheck(new Date('2026-03-15T08:00:00.000Z'));

    expect(paymentRepo.save).not.toHaveBeenCalled();
    expect(leaseOrmRepo.save).not.toHaveBeenCalled();
    expect(whatsappService.sendMessage).not.toHaveBeenCalled();
  });

  it('no duplica el cobro si ya existe un pago registrado para el mismo mes', async () => {
    const lease = buildMockLease({ startDate: '2026-01-15' });
    leaseOrmRepo.find.mockResolvedValue([lease]);
    paymentRepo.findOne.mockResolvedValue({ id: 99, status: 'pagado' });

    await service.handleDailyPaymentCheck(new Date('2026-03-15T08:00:00.000Z'));

    expect(paymentRepo.save).not.toHaveBeenCalled();
    expect(whatsappService.sendMessage).not.toHaveBeenCalled();
  });
});
