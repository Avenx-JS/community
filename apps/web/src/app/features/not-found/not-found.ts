import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found',
  imports: [RouterLink],
  template: `
    <main>
      <h1>Page not found</h1>
      <p>This page does not exist or is no longer available.</p>
      <a routerLink="/">Go to the home page</a>
    </main>
  `,
})
export class NotFound {}
