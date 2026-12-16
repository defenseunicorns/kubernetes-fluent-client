# Migrating to KFC 4

KFC 4 upgrades `@kubernetes/client-node` from 1.4 to 2.0. Existing KFC 3 consumer
code may need the following changes.

## Required model fields

`models.V1TokenReviewSpec.token` and `models.V1CronJob.spec` are now required:

```ts
import { models } from "kubernetes-fluent-client";

const review: models.V1TokenReviewSpec = {
  audiences: ["kubernetes"],
  token: suppliedToken,
};

const cronJob: models.V1CronJob = {
  metadata: { name: "scheduled-job" },
  spec: {
    schedule: "0 * * * *",
    jobTemplate: {
      spec: {
        template: {
          spec: {
            containers: [{ name: "job", image: "example/job:1" }],
            restartPolicy: "Never",
          },
        },
      },
    },
  },
};
```

If your code assembles objects incrementally, use `Partial<models.V1TokenReviewSpec>`
or `Partial<models.V1CronJob>` during assembly, then supply the required fields before
using the complete model. `Partial` only changes compile-time checking; it does not
validate requests.

## Removed model exports

All names below are members of KFC's `models` namespace. Families include the listed
suffixes; each removed name is recorded in `release-compatibility.json`.

| Removed exports                                                  | Migration target                                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `V1alpha1PodCertificateRequest`, plus `List`, `Spec`, `Status`   | Corresponding `V1beta1PodCertificateRequest` family                                               |
| `V1alpha1StorageVersionMigration`, plus `List`, `Spec`, `Status` | Corresponding `V1beta1StorageVersionMigration` family                                             |
| `V1alpha1VolumeAttributesClass`, plus `List`                     | `V1beta1VolumeAttributesClass` family, or the exported `V1` family when supported by your cluster |
| `V1alpha3CELDeviceSelector`, `V1alpha3DeviceSelector`            | `V1CELDeviceSelector`, `V1DeviceSelector`                                                         |
| `V1alpha1GroupVersionResource`                                   | `models.V1beta1StorageVersionMigrationSpec["resource"]`                                           |
| `V1alpha1MigrationCondition`                                     | `NonNullable<models.V1beta1StorageVersionMigrationStatus["conditions"]>[number]`                  |

These are migration targets, not drop-in aliases. Update the resource `apiVersion` and
review payload fields against your cluster's supported APIs. In particular, the beta
StorageVersionMigration resource uses a group/resource reference without `version` and
standard conditions; beta PodCertificateRequest requires `stubPKCS10Request`.
See the Kubernetes 1.36 references for
[StorageVersionMigration](https://v1-36.docs.kubernetes.io/docs/reference/kubernetes-api/storagemigration/storage-version-migration-v1beta1/),
[PodCertificateRequest](https://v1-36.docs.kubernetes.io/docs/reference/kubernetes-api/certificates/pod-certificate-request-v1beta1/),
and [DeviceClass](https://v1-36.docs.kubernetes.io/docs/reference/kubernetes-api/resource/device-class-v1/).

## HTTP integration

KFC's fetch wrapper continues to use Undici. The upstream client now also uses Undici;
KFC takes authentication and TLS/proxy configuration from its request dispatcher.
Custom integrations that relied on node-fetch agents should review the
[client-node 2.0 release notes](https://github.com/kubernetes-client/javascript/releases/tag/2.0.0).
The deep `fluent/utils` export `getHTTPSAgent` is removed; integrations using it must
adopt the authenticated request-context dispatcher instead of converting node-fetch agents.
