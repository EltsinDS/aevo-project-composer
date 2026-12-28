# Changelog

## 0.1.3

- Track container readiness on Start. Click the status bar to hide and restore details without cancelling.
- Set waitForContainers and openBrowserOnStart per project or launch mode. Open configured local pages after successful startup.

## 0.1.2

- Stop and Show Services cover all declared profiles without asking for an environment or launch mode.
- Start picks the environment and configured mode. Local Docker sockets skip the extra confirmation.
- Support custom mode labels, an explicit all-profiles mode and AEVO_ENV_FILE for service-level presets.

## 0.1.1

- Configure a project in the selected folder's `.vscode/settings.json` using `aevoComposer.project` with editor completion.
- Keep existing `aevo.compose.json` files working when the folder setting is absent.
- Show a setup hint for missing configuration and identify missing Compose and environment files.

## 0.1.0

- Pick a Compose environment and service profile in a trusted workspace.
- Start, validate, inspect, restart and stop services from VS Code.
- Check readiness and choose a local URL after startup.
- Configure projects with JSON completion and try the included two-service example.
