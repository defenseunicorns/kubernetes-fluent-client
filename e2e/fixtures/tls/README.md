# Local TLS test fixture

`e2e/fetch.e2e.test.ts` calls `generateTLSFixture` from `generate.ts` during setup
to generate a fresh self-signed certificate and private key using OpenSSL 1.1.1
or later on `PATH`. The Ubuntu CI runners provide
OpenSSL; local runs need a compatible installation as well.

The certificate uses a P-256 key, covers `localhost` and `127.0.0.1`, and is valid
for one day. Generation has a five-second timeout. Files are created in a unique
system temporary directory and removed in a `finally` block before setup
continues, including when generation or reading fails. No PEM credentials are
checked into the repository.

Tests trust the generated certificate through a request-specific Undici agent,
leaving certificate verification enabled and global trust settings unchanged.
Separate agents verify rejection of an untrusted certificate and a mismatched
hostname. Agents and the loopback HTTPS server are closed after the suite.
