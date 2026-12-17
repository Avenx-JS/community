import { Component, input } from '@angular/core';

@Component({
  selector: 'app-loading-state',
  template: `<p role="status">{{ label() }}</p>`,
})
export class LoadingState {
  readonly label = input('Loading…');
}
