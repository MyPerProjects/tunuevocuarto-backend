import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PropertyRepository } from '../../infrastructure/persistence/property.repository';
import { LeaseRepository } from '../../infrastructure/persistence/lease.repository';
import { CreatePropertyDto } from '../../infrastructure/dtos/create-property.dto';
import {
  UpdatePropertyDto,
  UpdateFloorDto,
  UpdateUnitDto,
} from '../../infrastructure/dtos/update-property.dto';
import { Property } from '../../domain/entities/property.entity';
import { Floor } from '../../domain/entities/floor.entity';
import { Unit } from '../../domain/entities/unit.entity';

@Injectable()
export class PropertyService {
  constructor(
    private readonly propertyRepo: PropertyRepository,
    private readonly leaseRepo: LeaseRepository,
  ) {}

  async createProperty(
    dto: CreatePropertyDto,
    userId: number,
  ): Promise<Property> {
    const property = this.propertyRepo.ormRepository.create({
      name: dto.name,
      address: dto.address,
      imageUrl: dto.imageUrl,
      owner: { id: userId },
      floors: dto.floors.map((f) => ({
        level: f.level,
        units: f.units.map((u) => ({
          unitNumber: u.unitNumber,
          price: u.price,
          status: u.status,
          type: u.type,
        })),
      })),
    });

    return await this.propertyRepo.ormRepository.save(property);
  }

  async findAll(userId: number): Promise<Property[]> {
    return await this.propertyRepo.ormRepository.find({
      where: { owner: { id: userId } },
      relations: ['floors', 'floors.units'],
      order: { floors: { level: 'ASC' } },
    });
  }

  async findOne(id: number, userId: number): Promise<Property> {
    const property = await this.propertyRepo.ormRepository.findOne({
      where: { id, owner: { id: userId } },
      relations: ['floors', 'floors.units'],
    });

    if (!property) {
      throw new NotFoundException(
        'Propiedad no encontrada o no tienes permisos sobre ella',
      );
    }

    return property;
  }

  async updateProperty(
    id: number,
    dto: UpdatePropertyDto,
    userId: number,
  ): Promise<Property> {
    const property = await this.findOne(id, userId);

    // Blindaje contra IDOR y cambios ilegales del estado "ocupado"
    const ownedFloorIds = new Set(property.floors.map((f) => f.id));
    const existingUnitsById = new Map<number, Unit>(
      property.floors.flatMap((f) => f.units.map((u) => [u.id, u] as const)),
    );

    if (dto.floors) {
      const submittedUnitIds = new Set<number>();

      for (const floorDto of dto.floors) {
        if (floorDto.id !== undefined && !ownedFloorIds.has(floorDto.id)) {
          throw new ForbiddenException(
            'Uno de los pisos enviados no pertenece a esta propiedad',
          );
        }
        for (const unitDto of floorDto.units) {
          if (unitDto.id !== undefined) {
            submittedUnitIds.add(unitDto.id);
            const existingUnit = existingUnitsById.get(unitDto.id);
            if (!existingUnit) {
              throw new ForbiddenException(
                'Una de las unidades enviadas no pertenece a esta propiedad',
              );
            }
            if (
              existingUnit.status === 'ocupado' &&
              unitDto.status !== 'ocupado'
            ) {
              throw new BadRequestException(
                `No puedes cambiar el estado de la unidad ${existingUnit.unitNumber} mientras tenga un contrato activo`,
              );
            }
            if (
              existingUnit.status !== 'ocupado' &&
              unitDto.status === 'ocupado'
            ) {
              throw new BadRequestException(
                `La unidad ${existingUnit.unitNumber} solo puede pasar a "ocupado" registrando un contrato`,
              );
            }
          } else if (unitDto.status === 'ocupado') {
            throw new BadRequestException(
              'No puedes crear una unidad nueva directamente en estado "ocupado"',
            );
          }
        }
      }

      // Impedimos omitir/desvincular silenciosamente una unidad que esté actualmente ocupada
      for (const [
        existingUnitId,
        existingUnit,
      ] of existingUnitsById.entries()) {
        if (
          existingUnit.status === 'ocupado' &&
          !submittedUnitIds.has(existingUnitId)
        ) {
          throw new BadRequestException(
            `No puedes eliminar ni omitir la unidad ${existingUnit.unitNumber} mientras tenga un contrato activo`,
          );
        }
      }
    }

    property.name = dto.name ?? property.name;
    property.address = dto.address ?? property.address;
    property.imageUrl = dto.imageUrl ?? property.imageUrl;

    if (dto.floors) {
      property.floors = dto.floors.map((f: UpdateFloorDto) => {
        const floor = new Floor();
        if (f.id !== undefined) floor.id = f.id;
        floor.level = f.level;
        floor.units = f.units.map((u: UpdateUnitDto) => {
          const unit = new Unit();
          if (u.id !== undefined) unit.id = u.id;
          unit.unitNumber = u.unitNumber;
          unit.price = u.price;
          unit.status = u.status;
          unit.type = u.type;
          return unit;
        });
        return floor;
      });
    }

    return await this.propertyRepo.ormRepository.save(property);
  }

  async removeProperty(id: number, userId: number): Promise<void> {
    const property = await this.propertyRepo.ormRepository.findOne({
      where: { id, owner: { id: userId } },
    });
    if (!property) {
      throw new NotFoundException('Propiedad no encontrada o no autorizada');
    }

    const associatedLeasesCount = await this.leaseRepo.ormRepository.count({
      where: { unit: { floor: { property: { id } } } },
    });

    if (associatedLeasesCount > 0) {
      throw new BadRequestException(
        'No se puede eliminar una propiedad que tiene contratos registrados. Elimina primero sus contratos asociados.',
      );
    }

    await this.propertyRepo.ormRepository.remove(property);
  }
}
