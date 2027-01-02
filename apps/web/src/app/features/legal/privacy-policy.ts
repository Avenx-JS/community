import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { describePage } from '../../core/rendering/page-meta';
import { LegalDetail } from './legal-detail';
import { isDraft, LEGAL_DETAILS } from './legal-details';
import { LegalStatus } from './legal-status';
import { STORED_DATA } from './stored-data';

/** What the platform does with personal data. Its source is docs/personal-data.md. */
@Component({
  selector: 'app-privacy-policy',
  imports: [LegalDetail, LegalStatus, RouterLink],
  template: `
    <h1>Privacy policy</h1>
    <app-legal-status />
    <p>
      This page says what the Avenx.js community platform stores about you, why, for how long, and
      how you get a copy or have it deleted. You can read public content without an account. There
      is no advertising and no analytics service, and the pages load nothing from other websites.
    </p>

    <section class="stack" aria-labelledby="responsible">
      <h2 id="responsible">Who is responsible</h2>
      <dl>
        <dt>Operator</dt>
        <dd><app-legal-detail [value]="details.operator" missing="name of the operator" /></dd>
        <dt>Address</dt>
        <dd><app-legal-detail [value]="details.postalAddress" missing="postal address" /></dd>
        <dt>Contact</dt>
        <dd><app-legal-detail [value]="details.contact" missing="contact for data requests" /></dd>
      </dl>
    </section>

    <section class="stack" aria-labelledby="stored">
      <h2 id="stored">What is stored</h2>
      @for (data of storedData; track data.title) {
        <h3>{{ data.title }}</h3>
        <dl>
          <dt>What</dt>
          <dd>{{ data.what }}</dd>
          <dt>Why</dt>
          <dd>{{ data.why }}</dd>
          <dt>How long</dt>
          <dd>{{ data.kept }}</dd>
        </dl>
      }
      <h3>Legal basis</h3>
      <p>
        <app-legal-detail [value]="details.legalBasis" missing="legal basis of each purpose" />
      </p>
    </section>

    <section class="stack" aria-labelledby="browser">
      <h2 id="browser">In your browser</h2>
      <ul>
        <li>
          The cookie <code>refresh_token</code> keeps you signed in. It is set when you sign in or
          register, and lasts until you sign out, 30 days at most.
        </li>
        <li>The entry <code>theme</code> remembers a light or dark theme, if you choose one.</li>
        <li>
          The entry <code>push-subscription</code> remembers that browser notifications are on, for
          which account and under which address.
        </li>
      </ul>
    </section>

    <section class="stack" aria-labelledby="receivers">
      <h2 id="receivers">Who can see it</h2>
      <ul>
        <li>
          <strong>Everyone:</strong> your username, profile and join date, whom you follow and who
          follows you, the communities you created or moderate, and what you publish in public
          communities. Never your email address.
        </li>
        <li>
          <strong>Moderators</strong> of a community: its members, requests to join, reports,
          removed content, messages to them and their own notes.
        </li>
        <li>
          <strong>Administrators:</strong> account details except the email address, reports,
          suspensions, bans, appeals and logs.
        </li>
        <li><strong>The operators of the server:</strong> everything that is stored.</li>
      </ul>
      <p>These services process data for the platform:</p>
      <dl>
        <dt>Server</dt>
        <dd>
          <app-legal-detail [value]="details.hostingProvider" missing="hosting provider, country" />
        </dd>
        <dt>Email</dt>
        <dd>
          <app-legal-detail [value]="details.emailProvider" missing="email provider, country" />
        </dd>
        <dt>Backups, encrypted</dt>
        <dd>
          <app-legal-detail [value]="details.backupProvider" missing="backup storage, country" />
        </dd>
        <dt>Browser notifications, if you turn them on</dt>
        <dd>
          The service of your browser’s maker: Google, Mozilla, Microsoft or Apple. It learns when
          you get a notification, but cannot read it.
        </dd>
      </dl>
    </section>

    <section class="stack" aria-labelledby="copy">
      <h2 id="copy">Get a copy of your data</h2>
      <p>
        The platform can put your data into a JSON file. This website has no page for it yet. Ask
        for your copy here:
        <app-legal-detail [value]="details.contact" missing="contact for data requests" />
      </p>
      <p>
        If you work with the API, you can create the file yourself while you are signed in, also
        with a suspended or banned account: <code>POST /api/users/me/export</code> starts it, and
        <code>GET /api/users/me/export/</code> with the ID from the answer downloads it. You can
        download it once, within 24 hours, and start three a day.
      </p>
      <p>
        The file contains your account, settings and lists, posts, comments, votes, notifications,
        sessions, reports you filed, appeals and messages with moderators. It does not contain:
      </p>
      <ul>
        <li>
          whom you follow and who follows you, earlier versions of your posts and comments,
          community rules you accepted, and your suspensions and bans,
        </li>
        <li>the uploaded files themselves, which it only lists,</li>
        <li>what others wrote about you, such as reports and notes of moderators.</li>
      </ul>
      <p>Ask us if you need any of that.</p>
    </section>

    <section class="stack" aria-labelledby="deletion">
      <h2 id="deletion">Have your data deleted</h2>
      <p>
        <strong>Posts</strong> you can delete yourself, on the post. This also deletes the comments
        on it. <strong>Comments</strong> cannot be deleted on this website yet: ask us, or use
        <code>DELETE /api/comments/</code> with the ID of the comment. This also deletes the replies
        to it.
      </p>
      <p>
        <strong>Your account:</strong> this website has no page for it yet. Ask for the deletion
        here:
        <app-legal-detail [value]="details.contact" missing="contact for data requests" />
        With the API, <code>DELETE /api/users/me</code> with your password deletes it at once. It
        cannot be undone.
      </p>
      <p>When your account is deleted:</p>
      <ul>
        <li>
          Your username and email address are replaced by placeholders, and somebody else can then
          register with that username. Your password, display name, biography, picture, settings,
          lists, notifications and exports are deleted, and you are signed out everywhere.
        </li>
        <li>
          Your posts, comments and votes stay, so that conversations remain readable. Posts and
          comments are shown as by a deleted user. Delete them first if you do not want that.
        </li>
        <li>
          Messages with moderators and the other moderation records stay. Logs of moderators and
          administrators keep the username you had then, and so does what others wrote about you.
        </li>
      </ul>
      <p>
        If you own a community, transfer or delete it first. A suspended or banned account cannot be
        deleted this way, and neither can the last administrator’s. Write to us in these cases.
      </p>
    </section>

    <section class="stack" aria-labelledby="complaints">
      <h2 id="complaints">Questions and complaints</h2>
      <p>
        Write to
        <app-legal-detail [value]="details.contact" missing="contact for data requests" />
        if something is wrong or you object to how your data is used. You can also complain to the
        supervisory authority:
        <app-legal-detail [value]="details.supervisoryAuthority" missing="supervisory authority" />
      </p>
      <p>The <a routerLink="/terms">terms of use</a> say what applies when you take part.</p>
    </section>
  `,
  styleUrl: './legal-page.scss',
  host: { class: 'stack' },
})
export class PrivacyPolicy {
  protected readonly details = inject(LEGAL_DETAILS);
  protected readonly storedData = STORED_DATA;

  constructor() {
    const draft = isDraft(this.details);
    describePage(() => ({
      title: 'Privacy policy',
      description: 'What the Avenx.js community platform stores about you, why and for how long.',
      indexedAs: draft ? undefined : '/privacy',
    }));
  }
}
