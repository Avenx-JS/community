import { Component, signal } from '@angular/core';

// The Angular starter page, until the community front end has a real one.
@Component({
  selector: 'app-home',
  templateUrl: './home.html',
})
export class Home {
  protected readonly title = signal('web');
}
