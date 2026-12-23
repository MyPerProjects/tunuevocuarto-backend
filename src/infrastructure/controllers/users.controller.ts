import {
  Controller,
  Get,
  Patch,
  Body,
  UseGuards,
  Request,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { UsersService } from '../../application/services/users.service';
import { UpdateProfileDto } from '../dtos/update-profile.dto';
import type { AuthenticatedRequest } from '../auth/authenticated-request.interface';

@ApiTags('users')
@ApiBearerAuth('access-token')
@Controller('users')
@UseGuards(AuthGuard('jwt'))
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @ApiOperation({ summary: 'Obtener perfil del dueño autenticado' })
  @Get('profile')
  async getProfile(@Request() req: AuthenticatedRequest) {
    return await this.usersService.findByEmail(req.user.email);
  }

  @ApiOperation({ summary: 'Actualizar métodos de pago del dueño' })
  @Patch('profile')
  async updateProfile(
    @Request() req: AuthenticatedRequest,
    @Body() dto: UpdateProfileDto,
  ) {
    return await this.usersService.updateProfile(req.user.email, dto);
  }
}
