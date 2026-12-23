import { Module, Global } from '@nestjs/common';
import { WhatsappService } from '../../application/services/whatsapp.service';
import { WhatsappGateway } from '../gateways/whatsapp.gateway';
import { WhatsappController } from '../controllers/whatsapp.controller';
import { AuthModule } from '../auth/auth.module';

@Global()
@Module({
  imports: [AuthModule],
  controllers: [WhatsappController],
  providers: [WhatsappService, WhatsappGateway],
  exports: [WhatsappService, WhatsappGateway],
})
export class WhatsappModule {}
