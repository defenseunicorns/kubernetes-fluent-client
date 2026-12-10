import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { fetch } from "kubernetes-fluent-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Agent } from "undici";
import { generateTLSFixture } from "./fixtures/tls/generate.js";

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
