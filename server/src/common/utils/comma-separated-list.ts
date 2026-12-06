export const parseCommaSeparatedList = (rawList: string | undefined): string[] =>
  (rawList ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
