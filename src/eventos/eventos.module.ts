import { Global, Module } from '@nestjs/common';
import { PublicadorEventosService } from './publicador-eventos.service';

@Global()
@Module({
  providers: [PublicadorEventosService],
  exports: [PublicadorEventosService],
})
export class EventosModule {}
