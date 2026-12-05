export const getCodingFilename = (problemTitle: string, extension: string): string => {
  const baseName = problemTitle
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .trim()
    .split(/\s+/)
    .map((part, index) =>
      index === 0
        ? part.toLowerCase()
        : `${part.slice(0, 1).toUpperCase()}${part.slice(1).toLowerCase()}`
    )
    .join('');
  return `${baseName}.${extension}`;
};
