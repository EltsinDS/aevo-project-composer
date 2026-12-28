# AEVO Project Composer

Run Docker Compose projects from the VS Code Command Palette. Select an environment, choose which services to start and open the local app once Compose reports it ready.

![VS Code showing the API and full service profiles for a local project](assets/profile-picker.png)

[Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=aevo.aevo-project-composer) · [Download a VSIX](https://github.com/EltsinDS/aevo-project-composer/releases/latest) · [Publishing guide](https://github.com/EltsinDS/aevo-project-composer/blob/main/docs/PUBLISHING.md)

In VS Code or Cursor, search Extensions for `@id:aevo.aevo-project-composer`. If your registry has not indexed the release, download the VSIX from GitHub Releases and use **Extensions: Install from VSIX…**.

## Try the example

1. Install **AEVO Project Composer** in VS Code. You need Docker with Compose support for multiple `--env-file` flags and `up --wait` on your workspace host.
2. Download or clone [the repository](https://github.com/EltsinDS/aevo-project-composer). Open its [examples folder](https://github.com/EltsinDS/aevo-project-composer/tree/main/examples) as the workspace root. Review the files before trusting the folder.
3. Press **Ctrl+Shift+P** or **Cmd+Shift+P** and run **AEVO Project Composer: Validate Configuration**. Choose **sandbox** and **full**.
4. Run **AEVO Project Composer: Start** with those selections. Local Docker starts immediately after the final selection. Docker may download the example Python image on first use.
5. Select **Open local app**. The demo displays the selected mode and a fictional API address. Both example services bind to loopback, on ports 18765 and 18766.
6. Run **Show Services** to inspect the state of each service. Choose **Stop** when finished.

## Configure a project

Open the folder containing your project. Choose one configuration source per folder. Both use the same schema and resolve paths relative to that folder.

### Folder settings in VS Code or Cursor

With version 0.1.1 or later, add the following property to the folder's `.vscode/settings.json`. Preserve any existing editor settings.

```json
{
  "aevoComposer.project": {
    "project": "my-dev-stack",
    "compose": "compose.yaml",
    "environments": { "local": null },
    "builds": { "app": { "profiles": [], "urls": ["http://localhost:3000/"] } }
  }
}
```

The example assumes an existing Compose file with default services. Use **AEVO Project Composer: Validate Configuration** before **Start**.

### Standalone file

Alternatively, save the project object directly as `aevo.compose.json` in the workspace folder. This option also works with version 0.1.0. This example starts default services with **api**, and adds the `web` profile with **full**.

```json
{
  "project": "my-dev-stack",
  "compose": "compose.yaml",
  "baseEnv": "example.base",
  "environments": {
    "local": "example.api",
    "sandbox": "example.sandbox"
  },
  "builds": {
    "api": { "profiles": [], "urls": ["http://127.0.0.1:18765/"] },
    "full": { "profiles": ["web"], "urls": ["http://127.0.0.1:18766/"] }
  },
  "timeoutSeconds": 120
}
```

### Resolution and behavior

If both sources exist, the folder setting wins in full. An invalid project object blocks the command. The standalone file is used only when the setting is absent. User settings and settings common to an entire `.code-workspace` are ignored. In a multi-root workspace, the command asks for a folder. To migrate, copy the object from the file into `aevoComposer.project`, validate it, then remove the redundant file once everyone has updated.

- **Project** — choose a unique Compose name per checkout on each Docker context. Paths must point to files inside the selected workspace folder.
- **Environment** — Compose reads the optional base file and then the selected preset for variable interpolation. Shell variables can take precedence. For standard Compose defaults, omit `baseEnv` and set `"environments": { "local": null }`.
- **Launch modes** — each entry in `builds` is one menu item. Version 0.1.2 supports an optional display `label`. For example, use `"app": { "label": "Default", "profiles": [] }`, `"stories": { "label": "Storybook", "profiles": ["storybook"] }` and `"all": { "label": "Maximum", "profiles": ["*"] }`. Include Maximum only if all profiles are safe to run together. Single choices are automatic.
- **Preset path** — version 0.1.2 passes the selected preset's absolute path to Compose as `AEVO_ENV_FILE`. A service can use `env_file: ["${AEVO_ENV_FILE:-./local.env}"]` to read it directly. Only use presets intended for that service. The fallback is relative to the Compose file.
- **Container variables** — explicitly pass interpolated values in your service's `environment` block. An existing service-level `env_file` can otherwise keep old values. See the [working Compose file](https://github.com/EltsinDS/aevo-project-composer/blob/main/examples/compose.yaml). Keep real environment files out of version control.
- **Readiness** — define a health check for each service that takes time to start. Without one, a running container may still be starting. The wait timeout accepts 1–900 seconds.
- **Browser** — optional HTTP(S) links must use localhost, a subdomain of localhost, 127.0.0.1 or [::1]. By default, choose a URL explicitly after startup.

## Startup progress and browser tabs

In 0.1.3, click the project in the status bar to collapse or restore the startup notification. The count shows ready services, not elapsed time. Hiding details keeps Compose running. To interrupt the Docker client, use Cancel in the expanded notification.

Example settings inside `aevoComposer.project` or the standalone project file:

```json
{
  "openBrowserOnStart": true,
  "waitForContainers": ["api"],
  "builds": {
    "api": { "profiles": [], "urls": ["http://localhost:3000/"] },
    "full": {
      "profiles": ["web"],
      "waitForContainers": ["api", "web"],
      "urls": ["http://localhost:3000/", "http://localhost:6006/"]
    }
  }
}
```

- **openBrowserOnStart** accepts `true` for all distinct URLs in order, `false` for none, or `"ask"` (default) for a picker. A mode can override the project. Only Start opens pages. Review local URLs before enabling automatic opening.
- **waitForContainers** accepts service names, full container names or project-relative replica names like `web-1`. Prefer an array. A space-separated string also works. A mode replaces the project list. An empty list delegates readiness to Compose. Use the names of long-running services in the selected mode. Exclude one-shot installers.
- Compose must finish `up --wait` successfully first. Explicit targets are checked again before opening pages. All matched replicas must be running and healthy if a health check exists. Without one, running is sufficient. The timeout uses `timeoutSeconds`. Check spelling, profiles and service health if the wait expires.

## Commands

| Command | Scope |
| --- | --- |
| Validate Configuration | Checks the selected configuration using Compose without starting services |
| Start | Applies the chosen settings and waits for running or healthy services |
| Show Services | Lists state and health across all profiles in the project |
| Restart | Restarts services for the last successful selection. Use Start to apply configuration changes |
| Stop | Stops the project's declared services across all profiles, retaining containers and volumes |

Stop and Show Services skip both pickers, even before the first start. Compose uses the last available selection or the first configured environment for interpolation. Use a valid local preset first. A multi-root workspace still requires a folder choice. Start, Restart and Stop run immediately on a local Docker socket. Remote or custom endpoints require confirmation.

Switching profiles can leave earlier services running. Use Stop before switching if needed. Cancelling an operation interrupts the Docker client. Check service status afterwards.

## Trust and privacy

This extension runs only in trusted workspaces. Review Compose files, includes, mounts, images and your current Docker context before use. Docker services can access host resources. The extension does not collect telemetry. It does not edit your environment files, delete lockfiles or prune Docker resources.

## Development

Read the [core behavior and regression checks](https://github.com/EltsinDS/aevo-project-composer/blob/main/docs/CORE.md) before extending commands or settings.

Use Node.js 24 and npm. Run `npm ci --ignore-scripts`, `npm test` and `npm run package`. Run `npm run test:compose` separately on a local Docker host with the example image available and both test ports free. The test removes its own temporary Compose project.

[Report an issue](https://github.com/EltsinDS/aevo-project-composer/issues) · [Publishing guide](https://github.com/EltsinDS/aevo-project-composer/blob/main/docs/PUBLISHING.md) · [MIT license](https://github.com/EltsinDS/aevo-project-composer/blob/main/LICENSE)

## Release rehearsal

After the main branch CI passes, select **Actions → Release rehearsal → Run workflow** on main. Enter the full 40-character commit SHA you reviewed. If main advanced, review the new commit before retrying. The workflow checks the candidate on a temporary GitHub-hosted runner and records the result in the run summary. By default it has read-only repository access and discards the build. Publishing and deployment remain separate.

### Optional signed candidate

Maintainers can select **candidate** to retain the tested `aevo-project-composer.vsix` for three days in public Actions artifacts. Configure the `candidate-review` environment on main first, with the designated reviewer, no admin bypass and no secrets. Check the exact revision, artifact ID and file SHA-256 in the build summary before approving. Reject unexpected requests. Approval signs public provenance in Sigstore, which persists beyond artifact expiry. It grants no release or deployment.

A fresh hosted job checks the review, artifact, CI and current main without checking out or running application code. It signs and verifies the file. If main changes, a check fails or the artifact expires, dispatch a new run and review it again. Forks must adapt the repository and reviewer IDs to their own trust policy.

Download the candidate from that run, compare the file SHA-256 with the reviewed digest and verify its provenance using the full reviewed SHA.

```sh
gh attestation verify aevo-project-composer.vsix --repo EltsinDS/aevo-project-composer \
  --signer-workflow EltsinDS/aevo-project-composer/.github/workflows/rehearsal.yml \
  --source-ref refs/heads/main --source-digest "$REVIEWED_SHA" --deny-self-hosted-runners
```

### Test the approval rule

Configure the environment `approval-test` with a required reviewer, no secrets and deployment access restricted to the main branch. Select **Actions → Test release approval → Run workflow** on main. Verify that the job waits for review. Cancel it to test the blocked path, or approve it to write the commit SHA to the run summary. The job has no repository permissions and performs no checkout, publication or deployment. Without an environment protection rule, GitHub can start this job immediately.
