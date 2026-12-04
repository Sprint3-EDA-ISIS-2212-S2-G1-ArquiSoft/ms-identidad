import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { configAws } from './aws-config';
import { Sobre } from './sobre';

@Injectable()
export class PublicadorEventosService implements OnModuleDestroy {
  private readonly logger = new Logger(PublicadorEventosService.name);
  private readonly sns: SNSClient;

  constructor(config: ConfigService) {
    this.sns = new SNSClient({ ...configAws(config), maxAttempts: 3 });
  }

  async publicar<T>(
    topicArn: string | undefined,
    sobre: Sobre<T>,
  ): Promise<string> {
    if (!topicArn) {
      throw new Error(`Falta el ARN del topic para ${sobre.type}`);
    }
    const respuesta = await this.sns.send(
      new PublishCommand({
        TopicArn: topicArn,
        Message: JSON.stringify(sobre),
        MessageAttributes: {
          type: { DataType: 'String', StringValue: sobre.type },
          correlationId: {
            DataType: 'String',
            StringValue: sobre.correlationId,
          },
        },
      }),
    );
    this.logger.debug(
      `${sobre.type} ${sobre.eventId} publicado (${respuesta.MessageId})`,
    );
    return respuesta.MessageId ?? '';
  }

  onModuleDestroy(): void {
    this.sns.destroy();
  }
}
