import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fetch } from "kubernetes-fluent-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Agent } from "undici";

describe("kfc fetch over HTTPS", () => {
  let trustedAgent: Agent;
  let untrustedAgent: Agent;
  let mismatchedAgent: Agent;

  // Keep real HTTPS coverage independent of external services and Kubernetes.
  const server = createServer((request, response) => {
    if (request.url === "/text") {
      response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("KFC fetch text fixture\n");
    } else if (request.url === "/json") {
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ id: 1, name: "kfc-fixture" }));
    } else {
      response.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ message: "Service unavailable" }));
    }
  });
  let baseURL: string;

  beforeAll(async () => {
    const { cert, key } = await generateTLSFixture();
    server.setSecureContext({ cert, key });
    // Trust the fixture only for these requests; retain certificate verification.
    trustedAgent = new Agent({ connect: { ca: cert } });
    untrustedAgent = new Agent({ connect: { ca: [] } });
    mismatchedAgent = new Agent({ connect: { ca: cert, servername: "mismatch.invalid" } });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    baseURL = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await Promise.all([trustedAgent?.close(), untrustedAgent?.close(), mismatchedAgent?.close()]);
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close(error => (error ? reject(error) : resolve()));
      });
    }
  });

  it("returns a text response", async () => {
    const response = await fetch<string>(`${baseURL}/text`, { dispatcher: trustedAgent });

    expect(response.ok).toBe(true);
    expect(response.status).toBe(200);
    expect(response.data).toBe("KFC fetch text fixture\n");
  });

  it("parses a JSON response", async () => {
    const response = await fetch<{ id: number; name: string }>(`${baseURL}/json`, {
      dispatcher: trustedAgent,
    });

    expect(response.ok).toBe(true);
    expect(response.status).toBe(200);
    expect(response.data).toEqual({ id: 1, name: "kfc-fixture" });
  });

  it("preserves an HTTP error status and body", async () => {
    const response = await fetch<{ message: string }>(`${baseURL}/unavailable`, {
      dispatcher: trustedAgent,
    });

    expect(response.ok).toBe(false);
    expect(response.status).toBe(503);
    expect(response.data).toEqual({ message: "Service unavailable" });
  });

  it("rejects an untrusted certificate", async () => {
    const response = await fetch<string>(`${baseURL}/text`, { dispatcher: untrustedAgent });

    expect(response.ok).toBe(false);
    expect(response.data).toBeUndefined();
    expect(response.e).toMatchObject({ cause: { code: "DEPTH_ZERO_SELF_SIGNED_CERT" } });
  });

  it("rejects a certificate with a mismatched hostname", async () => {
    const response = await fetch<string>(`${baseURL}/text`, { dispatcher: mismatchedAgent });

    expect(response.ok).toBe(false);
    expect(response.data).toBeUndefined();
    expect(response.e).toMatchObject({ cause: { code: "ERR_TLS_CERT_ALTNAME_INVALID" } });
  });
});

/**
 * Generate short-lived loopback credentials and remove their temporary files.
 *
 * @returns certificate and private key for this test run
 */
async function generateTLSFixture(): Promise<{ cert: Buffer; key: Buffer }> {
  const directory = await mkdtemp(join(tmpdir(), "kfc-fetch-tls-"));
  const certPath = join(directory, "cert.pem");
  const keyPath = join(directory, "key.pem");
  const configPath = join(directory, "openssl.cnf");

  try {
    // Avoid dependence on machine-specific certificate defaults.
    await writeFile(configPath, "[req]\ndistinguished_name=dn\n[dn]\n");
    await promisify(execFile)(
      "openssl",
      [
        "req",
        "-config",
        configPath,
        "-x509",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:P-256",
        "-nodes",
        "-sha256",
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
        "-addext",
        "subjectAltName=DNS:localhost,IP:127.0.0.1",
        "-addext",
        "basicConstraints=critical,CA:FALSE",
        "-keyout",
        keyPath,
        "-out",
        certPath,
      ],
      { timeout: 5000 },
    );
    return { cert: await readFile(certPath), key: await readFile(keyPath) };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
