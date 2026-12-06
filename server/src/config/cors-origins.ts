import { parseCommaSeparatedList } from '@/common/utils/comma-separated-list.js';

const CORS_WILDCARD = '*';

export const parseCorsOrigins = parseCommaSeparatedList;

export const hasExplicitCorsOrigins = (rawOrigins: string | undefined): boolean => {
  const origins = parseCorsOrigins(rawOrigins);
  return origins.length > 0 && !origins.includes(CORS_WILDCARD);
};
