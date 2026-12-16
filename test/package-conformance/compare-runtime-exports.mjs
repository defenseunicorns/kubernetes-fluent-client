// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

export function compareRuntimeExports(
  baseline,
  candidate,
  baselineVersion,
  candidateVersion,
  transition,
) {
  const baselineMajor = Number(baselineVersion.split(".")[0]);
  const candidateMajor =
    candidateVersion === "0.0.0-development"
      ? transition.toMajor
      : Number(candidateVersion.split(".")[0]);
  const acceptingBreaks =
    baselineMajor === transition.fromMajor && candidateMajor === transition.toMajor;
  const problems = [];
  for (const [scope, actual, expected] of [
    ["root", candidate, baseline],
    ["models", candidate.models, baseline.models],
  ]) {
    for (const name of Object.keys(expected).sort()) {
      if (!actual || !Object.hasOwn(actual, name)) {
        if (acceptingBreaks && scope === "models" && transition.removedModels.includes(name))
          continue;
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
