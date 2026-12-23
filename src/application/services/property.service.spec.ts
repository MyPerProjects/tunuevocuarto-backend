import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PropertyService } from './property.service';
import type { PropertyRepository } from '../../infrastructure/persistence/property.repository';
import type { LeaseRepository } from '../../infrastructure/persistence/lease.repository';

describe('PropertyService', () => {
  let service: PropertyService;
  let propertyOrmRepo: {
    findOne: jest.Mock;
    save: jest.Mock;
    remove: jest.Mock;
  };
  let leaseOrmRepo: { count: jest.Mock };

  beforeEach(() => {
    propertyOrmRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((p) => Promise.resolve(p)),
      remove: jest.fn().mockResolvedValue(undefined),
    };
    leaseOrmRepo = {
      count: jest.fn().mockResolvedValue(0),
    };

    service = new PropertyService(
      { ormRepository: propertyOrmRepo } as unknown as PropertyRepository,
      { ormRepository: leaseOrmRepo } as unknown as LeaseRepository,
    );
  });

  it('rechaza con ForbiddenException si updateProperty recibe el ID de una unidad ajena (protección IDOR)', async () => {
    propertyOrmRepo.findOne.mockResolvedValue({
      id: 1,
      name: 'Casa Principal',
      address: 'Av. Lima 123',
      floors: [
        {
          id: 10,
          level: 1,
          units: [{ id: 100, unitNumber: 'C-101', price: 300 }],
        },
      ],
    });

    await expect(
      service.updateProperty(
        1,
        {
          floors: [
            {
              id: 10,
              level: 1,
              units: [
                {
                  id: 999, // ID que no pertenece a esta propiedad
                  unitNumber: 'C-999',
                  price: 100,
                  status: 'vacio',
                  type: 'Cuarto',
                },
              ],
            },
          ],
        },
        7,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('impide eliminar una propiedad si tiene contratos asociados', async () => {
    propertyOrmRepo.findOne.mockResolvedValue({
      id: 1,
      name: 'Casa Principal',
    });
    leaseOrmRepo.count.mockResolvedValue(2);

    await expect(service.removeProperty(1, 7)).rejects.toThrow(
      BadRequestException,
    );
    expect(propertyOrmRepo.remove).not.toHaveBeenCalled();
  });

  it('impide cambiar el estado de una unidad ocupada desde updateProperty', async () => {
    propertyOrmRepo.findOne.mockResolvedValue({
      id: 1,
      name: 'Casa Principal',
      address: 'Av. Lima 123',
      floors: [
        {
          id: 10,
          level: 1,
          units: [
            { id: 100, unitNumber: 'C-101', price: 300, status: 'ocupado' },
          ],
        },
      ],
    });

    await expect(
      service.updateProperty(
        1,
        {
          floors: [
            {
              id: 10,
              level: 1,
              units: [
                {
                  id: 100,
                  unitNumber: 'C-101',
                  price: 350,
                  status: 'vacio',
                  type: 'Cuarto',
                },
              ],
            },
          ],
        },
        7,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('impide pasar manualmente una unidad vacía a ocupado sin contrato', async () => {
    propertyOrmRepo.findOne.mockResolvedValue({
      id: 1,
      name: 'Casa Principal',
      address: 'Av. Lima 123',
      floors: [
        {
          id: 10,
          level: 1,
          units: [
            { id: 100, unitNumber: 'C-101', price: 300, status: 'vacio' },
          ],
        },
      ],
    });

    await expect(
      service.updateProperty(
        1,
        {
          floors: [
            {
              id: 10,
              level: 1,
              units: [
                {
                  id: 100,
                  unitNumber: 'C-101',
                  price: 300,
                  status: 'ocupado',
                  type: 'Cuarto',
                },
              ],
            },
          ],
        },
        7,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('impide omitir/desvincular una unidad ocupada del array floors', async () => {
    propertyOrmRepo.findOne.mockResolvedValue({
      id: 1,
      name: 'Casa Principal',
      address: 'Av. Lima 123',
      floors: [
        {
          id: 10,
          level: 1,
          units: [
            { id: 100, unitNumber: 'C-101', price: 300, status: 'ocupado' },
          ],
        },
      ],
    });

    await expect(
      service.updateProperty(
        1,
        {
          floors: [
            {
              id: 10,
              level: 1,
              units: [],
            },
          ],
        },
        7,
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
