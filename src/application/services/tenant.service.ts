import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { TenantRepository } from '../../infrastructure/persistence/tenant.repository';
import { LeaseRepository } from '../../infrastructure/persistence/lease.repository';
import { Tenant } from '../../domain/entities/tenant.entity';
import { User } from '../../domain/entities/user.entity';
import { CreateTenantDto } from '../../infrastructure/dtos/create-tenant.dto';
import { UpdateTenantDto } from '../../infrastructure/dtos/update-tenant.dto';

@Injectable()
export class TenantService {
  constructor(
    private readonly tenantRepo: TenantRepository,
    private readonly leaseRepo: LeaseRepository,
  ) {}

  async create(dto: CreateTenantDto, userId: number): Promise<Tenant> {
    const existingByDni = await this.tenantRepo.findByDniAndOwner(
      dto.dni,
      userId,
    );
    if (existingByDni) {
      throw new ConflictException(
        `Ya existe un inquilino registrado con el DNI ${dto.dni}`,
      );
    }

    const ownerRef = new User();
    ownerRef.id = userId;

    const tenantData: Partial<Tenant> = {
      firstName: dto.firstName,
      lastName: dto.lastName,
      dni: dto.dni,
      phoneNumber: dto.phoneNumber,
      owner: ownerRef,
    };

    return await this.tenantRepo.create(tenantData);
  }

  async findAll(userId: number): Promise<Tenant[]> {
    return await this.tenantRepo.findAll(userId);
  }

  async findOne(id: number, userId: number): Promise<Tenant> {
    const tenant = await this.tenantRepo.findOneByOwner(id, userId);

    if (!tenant) {
      throw new NotFoundException(
        `Inquilino con ID ${id} no encontrado o no autorizado`,
      );
    }
    return tenant;
  }

  async update(
    id: number,
    dto: UpdateTenantDto,
    userId: number,
  ): Promise<Tenant> {
    const tenant = await this.findOne(id, userId);

    if (dto.dni && dto.dni !== tenant.dni) {
      const existingByDni = await this.tenantRepo.findByDniAndOwner(
        dto.dni,
        userId,
      );
      if (existingByDni && existingByDni.id !== tenant.id) {
        throw new ConflictException(
          `Ya existe otro inquilino registrado con el DNI ${dto.dni}`,
        );
      }
    }

    const updatedTenant = this.tenantRepo.ormRepository.merge(tenant, dto);
    return await this.tenantRepo.ormRepository.save(updatedTenant);
  }

  async delete(id: number, userId: number): Promise<void> {
    const tenant = await this.findOne(id, userId);

    const associatedLeasesCount = await this.leaseRepo.ormRepository.count({
      where: { tenant: { id: tenant.id } },
    });

    if (associatedLeasesCount > 0) {
      throw new BadRequestException(
        'No se puede eliminar un inquilino que tiene contratos registrados. Elimina primero sus contratos asociados.',
      );
    }

    await this.tenantRepo.ormRepository.remove(tenant);
  }
}
