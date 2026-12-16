// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

export function compareRuntimeExports(baseline, candidate) {
  const problems = [];
  for (const [scope, actual, expected] of [
    ["root", candidate, baseline],
    ["models", candidate.models, baseline.models],
  ]) {
    for (const name of Object.keys(expected).sort()) {
      if (!actual || !Object.hasOwn(actual, name)) {
        problems.push(`${scope}.${name}: missing export`);
      } else if (typeof actual[name] !== typeof expected[name]) {
        problems.push(
          `${scope}.${name}: expected ${typeof expected[name]}, received ${typeof actual[name]}`,
        );
      }
    }
  }
  return problems;
}

export function requiresCompatibility(baselineVersion, candidateVersion) {
  const major = version => {
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
      throw new Error(`Invalid compatibility version: ${version}`);
    }
    return Number(version.split(".")[0]);
  };
  const baselineMajor = major(baselineVersion);
  const candidateMajor = major(candidateVersion);
  if (candidateMajor < baselineMajor) {
    throw new Error(`Candidate ${candidateVersion} is older than baseline major ${baselineMajor}`);
  }
  return candidateMajor === baselineMajor;
}
