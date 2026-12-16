// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import { models } from "kubernetes-fluent-client";

const cronJob: models.V1CronJob = {
  metadata: { name: "scheduled-job" },
  spec: { schedule: "0 * * * *", jobTemplate: {} },
};
void cronJob;
