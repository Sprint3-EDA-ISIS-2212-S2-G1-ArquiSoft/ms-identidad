import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { Repository } from 'typeorm';
import { TercerosClient } from '../clients/terceros.client';
import { PublicadorEventosService } from '../eventos/publicador-eventos.service';
import { crearSobre } from '../eventos/sobre';
import { Cliente } from './entities/cliente.entity';

export interface ConsentimientoRevocadoData {
  clienteId: string;
  documento: string;
  motivo: string;
  revocadoEn: string;
  versionConsentimiento: number;
}

@Injectable()
export class IdentidadService {
  private readonly logger = new Logger(IdentidadService.name);
  private readonly topicArn?: string;
  private readonly eventosHabilitados: boolean;

  constructor(
    @InjectRepository(Cliente)
    private readonly clienteRepository: Repository<Cliente>,
    private readonly tercerosClient: TercerosClient,
    private readonly publicador: PublicadorEventosService,
    private readonly config: ConfigService,
  ) {
    this.topicArn = this.config.get<string>(
      'SNS_TOPIC_CONSENTIMIENTO_REVOCADO_ARN',
    );
    this.eventosHabilitados =
      this.config.get<string>('EVENTOS_CONSENTIMIENTO_HABILITADOS', 'true') !==
      'false';
  }

  async listarClientes(documento?: string): Promise<Cliente[]> {
    return this.clienteRepository.find({
      where: documento ? { documento } : {},
      order: { nombre: 'ASC' },
    });
  }

  async getCliente(idCliente: string): Promise<Cliente> {
    // La columna id es uuid: consultar con un id mal formado revienta en
    // Postgres, asi que un id invalido se trata como inexistente (404).
    if (!isUUID(idCliente)) {
      throw new NotFoundException(`Cliente con id ${idCliente} no encontrado`);
    }
    const cliente = await this.clienteRepository.findOne({
      where: { id: idCliente },
    });
    if (!cliente) {
      throw new NotFoundException(`Cliente con id ${idCliente} no encontrado`);
    }
    return cliente;
  }

  /**
   * Busca el cliente por documento y, si no existe, lo crea despues de pasar
   * la verificacion KYC. Es la operacion que Distribucion invocaba en proceso
   * como identidadService.verificarYGuardar(nombre, documento).
   *
   * Idempotente respecto al documento: si ya existe se devuelve tal cual y no
   * se vuelve a llamar a Terceros.
   */
  async verificarYGuardar(
    nombre: string,
    documento: string,
    socioId?: string,
  ): Promise<Cliente> {
    let cliente = await this.clienteRepository.findOne({
      where: { documento },
    });
    if (!cliente) {
      // No existe, verificamos la identidad contra Terceros.
      const kycValido = await this.tercerosClient.verifyKyc(
        documento,
        nombre,
        socioId,
      );
      if (!kycValido) {
        throw new BadRequestException('Fallo en la verificación KYC');
      }

      cliente = this.clienteRepository.create({
        nombre,
        documento,
      });
      cliente = await this.clienteRepository.save(cliente);
    }
    return cliente;
  }

  async revocarConsentimiento(
    idCliente: string,
    motivo?: string,
    socioId?: string,
    correlationId?: string,
  ) {
    const cliente = await this.getCliente(idCliente);
    const ahora = new Date();
    cliente.consentimientoActivo = false;
    cliente.consentimientoRevocadoEn = ahora;
    cliente.consentimientoVersion = (cliente.consentimientoVersion ?? 1) + 1;
    cliente.actualizadoEn = ahora;
    await this.clienteRepository.save(cliente);

    const sobre = crearSobre<ConsentimientoRevocadoData>({
      type: 'identidad.ConsentimientoRevocado',
      producer: 'identidad',
      actor: socioId || idCliente,
      correlationId: correlationId || randomUUID(),
      occurredAt: ahora,
      data: {
        clienteId: cliente.id,
        documento: cliente.documento,
        motivo: motivo || 'Revocacion solicitada por el titular (Open Finance)',
        revocadoEn: ahora.toISOString(),
        versionConsentimiento: cliente.consentimientoVersion,
      },
    });

    let publicadoEnBroker = false;
    let messageId: string | null = null;
    if (this.eventosHabilitados && this.topicArn) {
      messageId = await this.publicador.publicar(this.topicArn, sobre);
      publicadoEnBroker = true;
      this.logger.log(
        `Consentimiento revocado para cliente ${cliente.id}; evento ${sobre.eventId} publicado (MessageId=${messageId})`,
      );
    } else {
      this.logger.warn(
        `Consentimiento revocado en BD para ${cliente.id} SIN publicacion al broker (modo linea base)`,
      );
    }

    return {
      clienteId: cliente.id,
      documento: cliente.documento,
      consentimientoActivo: false,
      consentimientoRevocadoEn: ahora.toISOString(),
      consentimientoVersion: cliente.consentimientoVersion,
      eventId: sobre.eventId,
      correlationId: sobre.correlationId,
      publicadoEnBroker,
      messageId,
    };
  }

  async otorgarConsentimiento(idCliente: string) {
    const cliente = await this.getCliente(idCliente);
    const ahora = new Date();
    cliente.consentimientoActivo = true;
    cliente.consentimientoRevocadoEn = null;
    cliente.consentimientoVersion = (cliente.consentimientoVersion ?? 1) + 1;
    cliente.actualizadoEn = ahora;
    await this.clienteRepository.save(cliente);
    return {
      clienteId: cliente.id,
      consentimientoActivo: true,
      consentimientoVersion: cliente.consentimientoVersion,
    };
  }
}
