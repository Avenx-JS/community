// MySQL 8's default authentication (caching_sha2_password) encrypts the password
// with the server's public key when the connection has no TLS. mysql2 fetches
// that key only when allowed, because somebody on the network path could send
// their own. The API reaches MySQL on the same host or over the private network
// of Docker Compose. Before connecting over any other network, use TLS instead.
export const ALLOW_PUBLIC_KEY_RETRIEVAL = true;
