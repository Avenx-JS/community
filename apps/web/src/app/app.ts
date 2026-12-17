import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AccountNotice } from './layout/account-notice';
import { SessionMenu } from './layout/session-menu';

@Component({
  selector: 'app-root',
  imports: [AccountNotice, RouterOutlet, SessionMenu],
  template: '<app-session-menu /><app-account-notice /><router-outlet />',
})
export class App {}
