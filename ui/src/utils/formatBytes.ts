const BYTES_PER_KILOBYTE = 1024;
const BYTES_PER_MEGABYTE = BYTES_PER_KILOBYTE * 1024;

export const formatBytes = (byteSize: number): string => {
  if (byteSize < BYTES_PER_KILOBYTE) return `${byteSize} B`;
  if (byteSize < BYTES_PER_MEGABYTE) return `${Math.round(byteSize / BYTES_PER_KILOBYTE)} KB`;
  return `${(byteSize / BYTES_PER_MEGABYTE).toFixed(1)} MB`;
};
