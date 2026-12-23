import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Req,
  Res,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from '../../application/services/auth.service';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { GoogleAuthGuard } from '../auth/google-auth.guard';
import { ExchangeCodeDto } from '../dtos/exchange-code.dto';
import type { GoogleAuthRequest } from '../auth/authenticated-request.interface';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @ApiOperation({ summary: 'Redirigir a Google' })
  @Get('google')
  @UseGuards(GoogleAuthGuard)
  googleAuth() {
    // Passport redirige automáticamente a Google
  }

  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Get('google/callback')
  @UseGuards(GoogleAuthGuard)
  async googleAuthRedirect(
    @Req() req: GoogleAuthRequest,
    @Res() res: Response,
  ) {
    const result = await this.authService.validateGoogleUser(req.user);
    const code = this.authService.createExchangeCode(result.access_token);

    const frontendUrl =
      process.env.FRONTEND_REDIRECT_URL || 'http://localhost:4200/dashboard';

    return res.redirect(`${frontendUrl}?code=${code}`);
  }

  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @ApiOperation({
    summary: 'Canjear código temporal de un solo uso por el JWT',
  })
  @HttpCode(HttpStatus.OK)
  @Post('exchange')
  exchangeCode(@Body() dto: ExchangeCodeDto) {
    return this.authService.consumeExchangeCode(dto.code);
  }
}
