# Local TLS test fixture

`localhost-cert.pem` and `localhost-key.pem` are a self-signed certificate and
publicly committed **test-only private key** for the loopback HTTPS server in
`e2e/fetch.e2e.test.ts`. Never use them outside tests.

The certificate covers `localhost` and `127.0.0.1` and is valid from January 1,
2020 through January 1, 2120. Fixed dates avoid dependence on certificate
generation time or frequent renewals. Tests trust this certificate through a
request-specific Undici agent, leaving certificate verification enabled and
global trust settings unchanged. Separate agents verify rejection of an
untrusted certificate and a mismatched hostname.

To regenerate the fixtures with OpenSSL 4 or later, run from the repository root:

```sh
openssl req -new -newkey rsa:2048 -noenc \
  -keyout e2e/fixtures/tls/localhost-key.pem \
  -out /tmp/kfc-localhost.csr \
  -subj '/CN=KFC local TLS test fixture'

cat > /tmp/kfc-localhost-extensions.cnf <<'EOF'
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = DNS:localhost,IP:127.0.0.1
EOF

openssl x509 -req -in /tmp/kfc-localhost.csr \
  -signkey e2e/fixtures/tls/localhost-key.pem \
  -out e2e/fixtures/tls/localhost-cert.pem \
  -set_serial 1 -not_before 20200101000000Z -not_after 21200101000000Z \
  -extfile /tmp/kfc-localhost-extensions.cnf
```

OpenSSL is only needed to regenerate these checked-in fixtures, not to run tests.
