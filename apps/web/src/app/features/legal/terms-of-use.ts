import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { describePage } from '../../core/rendering/page-meta';
import { LegalDetail } from './legal-detail';
import { isDraft, LEGAL_DETAILS } from './legal-details';
import { LegalStatus } from './legal-status';

/** What applies between the operator and the members. */
@Component({
  selector: 'app-terms-of-use',
  imports: [LegalDetail, LegalStatus, RouterLink],
  template: `
    <h1>Terms of use</h1>
    <app-legal-status />
    <p>
      These terms apply when you use the Avenx.js community platform. It is run by
      <app-legal-detail [value]="details.operator" missing="name of the operator" />
      and is a public beta: functions can change, fail or disappear.
    </p>

    <section class="stack" aria-labelledby="account">
      <h2 id="account">Your account</h2>
      <ul>
        <li>You can read public content without an account.</li>
        <li>
          Minimum age: <app-legal-detail [value]="details.minimumAge" missing="minimum age" />
        </li>
        <li>
          Use an email address of your own. You have to confirm it before you can post, comment,
          upload files or create a community.
        </li>
        <li>
          Keep your password to yourself. You are responsible for what happens in your account.
        </li>
      </ul>
    </section>

    <section class="stack" aria-labelledby="content">
      <h2 id="content">What you publish</h2>
      <ul>
        <li>It stays yours, and you are responsible for it.</li>
        <li>
          Publish only what you have the right to. You allow the platform to store it and show it to
          everyone who can see the community, until you delete it.
        </li>
        <li>
          Deleting your account does not delete your posts and comments. Delete them first if you do
          not want them to stay.
        </li>
      </ul>
    </section>

    <section class="stack" aria-labelledby="rules">
      <h2 id="rules">Rules</h2>
      <p>Do not use the platform to:</p>
      <ul>
        <li>break the law or violate the rights of others,</li>
        <li>harass or threaten people, spread hatred, or publish their private data,</li>
        <li>impersonate somebody, send spam or manipulate votes,</li>
        <li>attack the platform, or get around its limits, blocks, suspensions or bans.</li>
      </ul>
      <p>
        A community can have rules of its own. You accept them before you take part there, and again
        when they change.
      </p>
    </section>

    <section class="stack" aria-labelledby="moderation">
      <h2 id="moderation">Moderation</h2>
      <ul>
        <li>You can report content and accounts that break the rules.</li>
        <li>
          Moderators of a community can remove and lock content there, and remove or ban members of
          that community. Message them if you disagree.
        </li>
        <li>
          Administrators can remove content, suspend communities, and suspend or ban accounts on the
          whole platform. You can appeal each of these decisions once, within 30 days. Another
          administrator decides on the appeal, if there is more than one.
        </li>
        <li>
          On this website you can so far appeal only a suspension or ban of your account. Reports,
          other appeals and messages to moderators need the API.
        </li>
        <li>
          While your account is suspended or banned, you can still sign in, appeal, read your
          notifications and messages, and create a copy of your data.
        </li>
      </ul>
    </section>

    <section class="stack" aria-labelledby="leaving">
      <h2 id="leaving">Leaving</h2>
      <p>
        You can have your account deleted at any time, except while it is suspended or banned. The
        <a routerLink="/privacy" fragment="deletion">privacy policy</a> says how, and what remains.
      </p>
    </section>

    <section class="stack" aria-labelledby="liability">
      <h2 id="liability">Liability and law</h2>
      <dl>
        <dt>Liability</dt>
        <dd><app-legal-detail [value]="details.liability" missing="liability" /></dd>
        <dt>Governing law and jurisdiction</dt>
        <dd>
          <app-legal-detail
            [value]="details.governingLaw"
            missing="governing law and place of jurisdiction"
          />
        </dd>
        <dt>Contact</dt>
        <dd><app-legal-detail [value]="details.contact" missing="contact" /></dd>
      </dl>
    </section>
  `,
  styleUrl: './legal-page.scss',
  host: { class: 'stack' },
})
export class TermsOfUse {
  protected readonly details = inject(LEGAL_DETAILS);

  constructor() {
    const draft = isDraft(this.details);
    describePage(() => ({
      title: 'Terms of use',
      description: 'What applies when you use the Avenx.js community platform.',
      indexedAs: draft ? undefined : '/terms',
    }));
  }
}
