// Native apps that may sign an account in through the browser
// (POST /auth/app-authorizations, POST /auth/app-token). A code is issued
// only to a known client, and only for one of its exact redirect URIs: the
// redirect is where the browser hands the code over, so an open one would hand
// it to whoever asked.

export interface AppClient {
  id: string;
  name: string;
  // Exact matches only: no prefixes, no wildcards.
  redirectUris: readonly string[];
}

// VS Code and the editors built on it register their own URI scheme, which
// vscode.env.uriScheme reports; the authority is the extension id.
const VS_CODE_SCHEMES = [
  'vscode',
  'vscode-insiders',
  'vscodium',
  'code-oss',
  'cursor',
  'windsurf',
] as const;

export const APP_CLIENTS: readonly AppClient[] = [
  {
    id: 'avenx-vscode',
    name: 'Avenx for VS Code',
    redirectUris: VS_CODE_SCHEMES.map(
      (scheme) => `${scheme}://avenx-js.avenx/auth`,
    ),
  },
];

export function findAppClient(clientId: string): AppClient | undefined {
  return APP_CLIENTS.find((client) => client.id === clientId);
}

export function isAllowedRedirect(
  client: AppClient,
  redirectUri: string,
): boolean {
  return client.redirectUris.includes(redirectUri);
}
