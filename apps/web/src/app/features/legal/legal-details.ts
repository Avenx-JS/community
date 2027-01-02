import { InjectionToken } from '@angular/core';

/**
 * What the code cannot know: only the maintainers can fill it in. `null` is shown as
 * open on the pages, and as long as one is left, both pages say that they are a draft
 * and stay out of search engines. Never put in a guess (docs/personal-data.md).
 */
export interface LegalDetails {
  /** Day of the maintainers' review, such as "1 March 2027". Set it last. */
  reviewedOn: string | null;
  operator: string | null;
  postalAddress: string | null;
  /** Where data requests and questions go. */
  contact: string | null;
  /** Name and country of each provider. */
  hostingProvider: string | null;
  emailProvider: string | null;
  backupProvider: string | null;
  legalBasis: string | null;
  supervisoryAuthority: string | null;
  minimumAge: string | null;
  liability: string | null;
  governingLaw: string | null;
}

export const LEGAL_DETAILS = new InjectionToken<LegalDetails>('LEGAL_DETAILS', {
  factory: () => ({
    reviewedOn: null,
    operator: null,
    postalAddress: null,
    contact: null,
    hostingProvider: null,
    emailProvider: null,
    backupProvider: null,
    legalBasis: null,
    supervisoryAuthority: null,
    minimumAge: null,
    liability: null,
    governingLaw: null,
  }),
});

export function isDraft(details: LegalDetails): boolean {
  return Object.values(details).some((value) => value === null);
}
