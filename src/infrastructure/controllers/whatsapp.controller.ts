import {
  Controller,
  Get,
  Post,
  Body,
  Req,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { WhatsappService } from '../../application/services/whatsapp.service';
import { SendTestMessageDto } from '../dtos/send-test-message.dto';
import type { AuthenticatedRequest } from '../auth/authenticated-request.interface';

@ApiTags('whatsapp')
@ApiBearerAuth('access-token')
@Controller('whatsapp')
@UseGuards(AuthGuard('jwt'))
export class WhatsappController {
  constructor(private readonly whatsappService: WhatsappService) {}

  @ApiOperation({ summary: 'Obtener estado actual, número vinculado y QR' })
  @Get('status')
  getStatus(@Req() req: AuthenticatedRequest) {
    return this.whatsappService.getSyncStatus(req.user.userId);
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Enviar mensaje de prueba por WhatsApp' })
  @Post('test-message')
  async sendTestMessage(
    @Req() req: AuthenticatedRequest,
    @Body() dto: SendTestMessageDto,
  ) {
    const result = await this.whatsappService.sendTestMessage(
      req.user.userId,
      dto?.phoneNumber,
    );

    if (!result.sent) {
      throw new BadRequestException(
        'No se pudo enviar el mensaje de prueba. Verifica que tu WhatsApp esté conectado.',
      );
    }

    return {
      message: `Mensaje de prueba enviado correctamente a ${result.to}`,
      to: result.to,
    };
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Cerrar sesión vinculada de WhatsApp' })
  @Post('logout')
  async logout(@Req() req: AuthenticatedRequest) {
    await this.whatsappService.logoutSession(req.user.userId);
    return { message: 'Sesión de WhatsApp destruida exitosamente' };
  }
}
