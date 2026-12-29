/** The router path of a section, from the address the shell gives it */
export const sectionRoute = (sectionPath: string): string =>
  `/${sectionPath.split('/').filter(Boolean).at(-1) ?? ''}`;
