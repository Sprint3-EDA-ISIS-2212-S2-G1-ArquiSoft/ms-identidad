import { ConfigService } from '@nestjs/config';

/**
 * Configuracion comun de los clientes SNS y SQS (misma convencion que
 * ms-distribucion y ms-cotizacion).
 */
export function configAws(config: ConfigService): {
  region: string;
  endpoint?: string;
} {
  const endpoint = config.get<string>('AWS_ENDPOINT_URL');
  return {
    region: config.get<string>('AWS_REGION', 'us-east-1'),
    ...(endpoint ? { endpoint } : {}),
  };
}
