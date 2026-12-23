import {
  Controller,
  Post,
  Body,
  Patch,
  Delete,
  Param,
  ParseIntPipe,
  Query,
  Get,
  UseGuards,
  Req,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { LeaseService } from '../../application/services/lease.service';
import {
  CreateLeaseDto,
  UpdatePaymentStatusDto,
} from '../dtos/create-lease.dto';
import type { AuthenticatedRequest } from '../auth/authenticated-request.interface';

@ApiTags('leases')
@ApiBearerAuth('access-token')
@UseGuards(AuthGuard('jwt'))
@Controller('leases')
export class LeaseController {
  constructor(private readonly leaseService: LeaseService) {}

  @ApiOperation({
    summary: 'Listar todos los contratos con filtros opcionales',
  })
  @Get()
  async findAll(
    @Req() req: AuthenticatedRequest,
    @Query('propertyId') propertyId?: string,
    @Query('status') status?: string,
    @Query('paymentStatus') paymentStatus?: string,
  ) {
    const parsedPropertyId = propertyId ? parseInt(propertyId, 10) : undefined;
    return await this.leaseService.findAllLeases(
      req.user.userId,
      parsedPropertyId && !Number.isNaN(parsedPropertyId)
        ? parsedPropertyId
        : undefined,
      status,
      paymentStatus,
    );
  }

  @ApiOperation({
    summary: 'Obtener historial mensual de pagos de un contrato',
  })
  @Get(':id/payments')
  async findPayments(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return await this.leaseService.getLeasePayments(id, req.user.userId);
  }

  @ApiOperation({ summary: 'Registrar un nuevo alquiler y ocupar el cuarto' })
  @Post()
  async create(@Body() dto: CreateLeaseDto, @Req() req: AuthenticatedRequest) {
    return await this.leaseService.createLease(dto, req.user.userId);
  }

  @ApiOperation({ summary: 'Actualizar estado de pago y disparar WhatsApp' })
  @Patch(':id/payment-status')
  async updatePaymentStatus(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: UpdatePaymentStatusDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return await this.leaseService.updatePaymentStatus(
      id,
      query.status,
      req.user.userId,
    );
  }

  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @ApiOperation({
    summary: 'Reenviar recordatorio de cobro por WhatsApp a contrato pendiente',
  })
  @Post(':id/remind')
  async sendReminder(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return await this.leaseService.sendPaymentReminder(id, req.user.userId);
  }

  @ApiOperation({ summary: 'Terminar un contrato y liberar el cuarto' })
  @Patch(':id/terminate')
  async terminate(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return await this.leaseService.terminateLease(id, req.user.userId);
  }

  @ApiOperation({ summary: 'Eliminar un contrato por error de registro' })
  @Delete(':id')
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return await this.leaseService.deleteLease(id, req.user.userId);
  }
}
