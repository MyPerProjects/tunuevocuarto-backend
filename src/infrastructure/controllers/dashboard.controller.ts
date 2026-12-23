import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { DashboardService } from '../../application/services/dashboard.service';
import { DashboardSummaryDto } from '../../infrastructure/dtos/dashboard-summary.dto';
import type { AuthenticatedRequest } from '../auth/authenticated-request.interface';

@ApiTags('dashboard')
@ApiBearerAuth('access-token')
@Controller('dashboard')
@UseGuards(AuthGuard('jwt'))
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @ApiOperation({ summary: 'Obtener KPIs y resumen operativo del dueño' })
  @Get('summary')
  async getSummary(
    @Req() req: AuthenticatedRequest,
  ): Promise<DashboardSummaryDto> {
    return await this.dashboardService.getSummary(req.user.userId);
  }
}
