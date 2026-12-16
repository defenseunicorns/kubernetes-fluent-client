// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import { models } from "kubernetes-fluent-client";

// Consumers could configure audiences before supplying a token.
const review: models.V1TokenReviewSpec = { audiences: ["kubernetes"] };
void review;
