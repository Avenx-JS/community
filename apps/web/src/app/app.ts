import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AccountNotice } from './layout/account-notice';

@Component({
  selector: 'app-root',
  imports: [AccountNotice, RouterOutlet],
  template: '<app-account-notice /><router-outlet />',
})
export class App {}
