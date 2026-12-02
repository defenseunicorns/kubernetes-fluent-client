import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fetch } from "kubernetes-fluent-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("kfc fetch", () => {
  // Keep real HTTP coverage independent of external services and Kubernetes.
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
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close(error => (error ? reject(error) : resolve()));
    });
  });

  it("returns a text response", async () => {
    const response = await fetch<string>(`${baseURL}/text`);

    expect(response.ok).toBe(true);
    expect(response.status).toBe(200);
    expect(response.data).toBe("KFC fetch text fixture\n");
  });

  it("parses a JSON response", async () => {
    const response = await fetch<{ id: number; name: string }>(`${baseURL}/json`);

    expect(response.ok).toBe(true);
    expect(response.status).toBe(200);
    expect(response.data).toEqual({ id: 1, name: "kfc-fixture" });
  });

  it("preserves an HTTP error status and body", async () => {
    const response = await fetch<{ message: string }>(`${baseURL}/unavailable`);

    expect(response.ok).toBe(false);
    expect(response.status).toBe(503);
    expect(response.data).toEqual({ message: "Service unavailable" });
  });
});
