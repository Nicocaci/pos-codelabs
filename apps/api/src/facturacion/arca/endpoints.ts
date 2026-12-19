import type { AmbienteArca } from '@codelabs-pos/shared';

export interface ArcaUrls {
  wsaa: string;
  wsfe: string;
}
export type ArcaEndpoints = Record<AmbienteArca, ArcaUrls>;

/** Token de inyección: los tests lo reemplazan por un ARCA simulado. */
export const ARCA_ENDPOINTS = Symbol('ARCA_ENDPOINTS');

export const arcaEndpoints: ArcaEndpoints = {
  HOMOLOGACION: {
    wsaa: 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms',
    wsfe: 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx',
  },
  PRODUCCION: {
    wsaa: 'https://wsaa.afip.gov.ar/ws/services/LoginCms',
    wsfe: 'https://servicios1.afip.gov.ar/wsfev1/service.asmx',
  },
};
