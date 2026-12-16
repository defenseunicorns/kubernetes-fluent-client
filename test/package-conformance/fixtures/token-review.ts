// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import { models } from "kubernetes-fluent-client";

const review: models.V1TokenReviewSpec = {
  audiences: ["kubernetes"],
  token: "example-token",
};
void review;
