/** One kind of personal data, in the words of the privacy policy. */
export interface StoredData {
  title: string;
  what: string;
  why: string;
  kept: string;
}

/** The short form of docs/personal-data.md, which names the code. Change both together. */
export const STORED_DATA: readonly StoredData[] = [
  {
    title: 'Your account',
    what: 'Your username, email address and role, your password as a hash only, the dates you registered and confirmed your address, and the time you last used the platform, accurate to five minutes. If you add them, also a display name, a biography and a picture.',
    why: 'To sign you in, to reach you, and to show who wrote something. Administrators use the time of last use for statistics and when they look at an account.',
    kept: 'As long as you have the account.',
  },
  {
    title: 'Your settings and lists',
    what: 'Your preferences with time zone and language, the communities you joined, muted or asked to join, your flairs, whom you follow or block, and what you saved or hid.',
    why: 'To show you the platform the way you set it up.',
    kept: 'Until you change them or delete your account. A request to join a community stays after the decision.',
  },
  {
    title: 'What you publish',
    what: 'Your posts, comments and uploaded files, earlier versions of posts and comments you edited, and your votes. We remove metadata such as the location from images, but not from videos.',
    why: 'To show them to others. Who can read a post or comment can also read its earlier versions. Others see the number of votes, not who voted.',
    kept: 'Until you delete the post or comment or withdraw the vote, even if you delete your account before. An upload that you never post is deleted after about a day.',
  },
  {
    title: 'Notifications',
    what: 'What happened, with a short excerpt of the content. If you turn on browser notifications, also the address your browser gives us for them and the identification of the browser.',
    why: 'To tell you about replies, mentions and decisions.',
    kept: 'Until you delete them or your account. The address for browser notifications is deleted when you turn them off or it stops working.',
  },
  {
    title: 'Sessions and codes',
    what: 'For each sign-in the time, the last use, the browser identification and a shortened IP address that shows only the network. Codes and tokens are stored as hashes, codes that confirm an email address together with that address.',
    why: 'To keep you signed in, to recognise a stolen session, and to check that an email address is yours.',
    kept: 'You are signed out after 30 days at most, and codes work for 24 hours at most. Expired entries have no fixed time limit yet. The hashes of old sign-in tokens stay even after you delete your account.',
  },
  {
    title: 'Limits against abuse',
    what: 'How often somebody tried something, under a keyed hash of the IP address, account, username, email address or code.',
    why: 'To stop spam and the guessing of passwords.',
    kept: 'One day at most.',
  },
  {
    title: 'Moderation',
    what: 'Reports, removed content with the reason, suspensions and bans, appeals, messages with moderators, notes of moderators about members, the community rules you accepted, and a log of what moderators and administrators did, with usernames.',
    why: 'To enforce the rules, to review decisions, and to keep banned people from coming back.',
    kept: 'Without a time limit, also after you delete your account.',
  },
  {
    title: 'Server logs',
    what: 'For each request your full IP address, the time, the address you opened with any search terms in it, and the browser identification. If an email cannot be sent, also its recipient.',
    why: 'To run the platform, find errors and fend off attacks.',
    kept: 'Until newer entries replace them. That depends on the number of requests, not on a fixed time.',
  },
  {
    title: 'Emails to you',
    what: 'Your address and the text of emails about your account.',
    why: 'To send codes and warn you about changes to your account.',
    kept: 'Until the email is sent. If sending keeps failing, the email stays in the queue, which keeps the last 1,000 of them.',
  },
  {
    title: 'Backups',
    what: 'An encrypted copy of the database and the uploaded files.',
    why: 'To restore the platform after a loss.',
    kept: 'About six months, and after that as long as the storage keeps deleted versions. Until then, a backup also contains what you have deleted.',
  },
];
