# AEVO Project Composer

Run Docker Compose projects from the VS Code Command Palette. Select an environment, choose which services to start and open the local app once Compose reports it ready.

![VS Code showing the API and full service profiles for a local project](assets/profile-picker.png)

[Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=aevo.aevo-project-composer) · [Download a VSIX](https://github.com/EltsinDS/aevo-project-composer/releases/latest) · [Publishing guide](https://github.com/EltsinDS/aevo-project-composer/blob/main/docs/PUBLISHING.md)

In VS Code or Cursor, search Extensions for `@id:aevo.aevo-project-composer`. If your registry has not indexed the release, download the VSIX from GitHub Releases and use **Extensions: Install from VSIX…**.

## Try the example

1. Install **AEVO Project Composer** in VS Code. You need Docker with Compose support for multiple `--env-file` flags and `up --wait` on your workspace host.
2. Download or clone [the repository](https://github.com/EltsinDS/aevo-project-composer). Open its [examples folder](https://github.com/EltsinDS/aevo-project-composer/tree/main/examples) as the workspace root. Review the files before trusting the folder.
3. Press **Ctrl+Shift+P** or **Cmd+Shift+P** and run **AEVO Project Composer: Validate Configuration**. Choose **sandbox** and **full**.
4. Run **AEVO Project Composer: Start** with those selections. Check the target and confirm. Docker may download the example Python image on first use.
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
- **Container variables** — explicitly pass interpolated values in your service's `environment` block. An existing service-level `env_file` can otherwise keep old values. See the [working Compose file](https://github.com/EltsinDS/aevo-project-composer/blob/main/examples/compose.yaml). Keep real environment files out of version control.
- **Readiness** — define a health check for each service that takes time to start. Without one, a running container may still be starting. The wait timeout accepts 1–900 seconds.
- **Browser** — optional HTTP(S) links must use localhost, a subdomain of localhost, 127.0.0.1 or [::1]. Choose a URL explicitly after startup.

## Commands

| Command | Scope |
| --- | --- |
| Validate Configuration | Checks the selected configuration using Compose without starting services |
| Start | Applies the chosen settings and waits for running or healthy services |
| Show Services | Lists state and health across all profiles in the project |
| Restart | Restarts services for the last successful selection. Use Start to apply configuration changes |
| Stop | Stops the project's declared services across all profiles, retaining containers and volumes |

Switching profiles can leave earlier services running. Use Stop before switching if needed. Cancelling an operation interrupts the Docker client. Check service status afterwards.

## Trust and privacy

This extension runs only in trusted workspaces. Review Compose files, includes, mounts, images and your current Docker context before use. Docker services can access host resources. The extension does not collect telemetry. It does not edit your environment files, delete lockfiles or prune Docker resources.

## Development

Use Node.js 24 and npm. Run `npm ci --ignore-scripts`, `npm test` and `npm run package`. Run `npm run test:compose` separately on a local Docker host with the example image available and both test ports free. The test removes its own temporary Compose project.

[Report an issue](https://github.com/EltsinDS/aevo-project-composer/issues) · [Publishing guide](https://github.com/EltsinDS/aevo-project-composer/blob/main/docs/PUBLISHING.md) · [MIT license](https://github.com/EltsinDS/aevo-project-composer/blob/main/LICENSE)
