import { inject, Injectable } from '@angular/core';
import { ApiConfiguration } from './generated/api-configuration';
import { MediaResponse } from './generated/models';

@Injectable({ providedIn: 'root' })
export class MediaUrls {
  private readonly rootUrl = inject(ApiConfiguration).rootUrl;

  /** Where to load the file from. The API returns a path of its own, or a full storage URL. */
  of(media: Pick<MediaResponse, 'url'>): string {
    return media.url.startsWith('/') ? this.rootUrl + media.url : media.url;
  }
}
