import { ErrorHandler, Injectable } from '@angular/core';
import { injectRenderContext } from './render-context';

/**
 * Angular only logs an error in a component and goes on, so the page would be
 * sent half finished, and with a 200. This tells server.ts to discard it.
 */
@Injectable()
export class ServerErrorHandler extends ErrorHandler {
  private readonly context = injectRenderContext();

  override handleError(error: unknown): void {
    super.handleError(error);
    this.context?.fail();
  }
}
