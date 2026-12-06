import type { FastifyServerOptions } from 'fastify';

export const createTrustProxyPolicy = (trustedHops: number): FastifyServerOptions['trustProxy'] =>
  trustedHops > 0 ? (_address, hopIndex) => hopIndex < trustedHops : false;
