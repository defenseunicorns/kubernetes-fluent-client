import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { fetch } from "kubernetes-fluent-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Agent } from "undici";

describe("kfc fetch over HTTPS", () => {
  const cert = readFileSync(new URL("./fixtures/tls/localhost-cert.pem", import.meta.url));
  const key = readFileSync(new URL("./fixtures/tls/localhost-key.pem", import.meta.url));
  // Trust the fixture only for these requests; retain certificate verification.
  const trustedAgent = new Agent({ connect: { ca: cert } });
  const untrustedAgent = new Agent({ connect: { ca: [] } });
  const mismatchedAgent = new Agent({ connect: { ca: cert, servername: "mismatch.invalid" } });

  // Keep real HTTPS coverage independent of external services and Kubernetes.
  const server = createServer({ cert, key }, (request, response) => {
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
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    baseURL = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await Promise.all([trustedAgent.close(), untrustedAgent.close(), mismatchedAgent.close()]);
    await new Promise<void>((resolve, reject) => {
      server.close(error => (error ? reject(error) : resolve()));
    });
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
