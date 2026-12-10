import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

/**
 * Generate short-lived loopback credentials and remove their temporary files.
 *
 * @returns certificate and private key for this test run
 */
export async function generateTLSFixture(): Promise<{ cert: Buffer; key: Buffer }> {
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
