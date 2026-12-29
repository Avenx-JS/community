import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Byline } from './byline';
import { MentionText, splitMentions } from './mention-text';

@Component({ template: '' })
class Dummy {}

describe('splitMentions', () => {
  it('links valid @usernames while preserving surrounding prose', () => {
    expect(splitMentions('Hi @alice and @bob_123!')).toEqual([
      { kind: 'text', value: 'Hi ' },
      { kind: 'mention', username: 'alice' },
      { kind: 'text', value: ' and ' },
      { kind: 'mention', username: 'bob_123' },
      { kind: 'text', value: '!' },
    ]);
  });

  it('ignores emails, double-@, too-short and too-long names', () => {
    const tooLong = `@${'a'.repeat(51)}`;
    expect(splitMentions(`a@b.example @@alice @ab ${tooLong} @ok1`)).toEqual([
      { kind: 'text', value: `a@b.example @@alice @ab ${tooLong} ` },
      { kind: 'mention', username: 'ok1' },
    ]);
  });

  it('ignores mentions inside URLs, inline code spans, and fenced code blocks', () => {
    const input = [
      'Visit https://example.com/@urluser and `@inline_user`',
      '```ts',
      'const handle = "@fenced_user";',
      '```',
      'Ask @real_user',
    ].join('\n');

    expect(splitMentions(input)).toEqual([
      {
        kind: 'text',
        value: [
          'Visit https://example.com/@urluser and `@inline_user`',
          '```ts',
          'const handle = "@fenced_user";',
          '```',
          'Ask ',
        ].join('\n'),
      },
      { kind: 'mention', username: 'real_user' },
    ]);
  });
});

describe('MentionText and Byline', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: '**', component: Dummy }])],
    });
  });

  it('renders HTML literally and links @mentions to user profiles', async () => {
    const fixture = TestBed.createComponent(MentionText);
    fixture.componentRef.setInput('text', '<b>hi</b> @alice_1');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('b')).toBeNull();
    expect(element.textContent).toBe('<b>hi</b> @alice_1');
    const link = element.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/users/alice_1');
    expect(link.textContent).toBe('@alice_1');
  });

  it('links known authors to their profile and leaves deleted users as plain text', async () => {
    const fixture = TestBed.createComponent(Byline);
    fixture.componentRef.setInput('author', 'kim');
    fixture.componentRef.setInput('createdAt', '2026-12-01T10:00:00.000Z');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const link = element.querySelector('a.author')!;
    expect(link.getAttribute('href')).toBe('/users/kim');
    expect(link.textContent).toBe('kim');

    fixture.componentRef.setInput('author', null);
    await fixture.whenStable();
    expect(element.querySelector('a.author')).toBeNull();
    expect(element.textContent).toContain('deleted user');
  });
});
