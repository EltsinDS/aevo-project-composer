# Core behavior since 0.1.3

Configure a project once. A developer opening a configured folder should only need to choose the environment and launch mode. Preserve this workflow when adding support for other stacks.

## What users can rely on

| Action | Expected behavior |
| --- | --- |
| Start | Choose the environment, then the mode defined by the project. Skip each single-option picker. Use the configured Compose project, environment files and profiles. |
| Start again | Read the latest settings and offer the choices again. Save the choice per folder only after startup succeeds. |
| Restart | Reuse the last valid, successful choice. Prompt when it is missing or obsolete. Restart existing containers. Use Start to apply new environment values. |
| Stop | Stop declared services across all profiles of the selected project, even in a fresh window. Keep containers, volumes and images. No environment or mode picker. |
| Show Services | Show the project's service states and health across all profiles without a saved selection. |
| Validate Configuration | Validate the selected combination without starting services or changing the remembered choice. |

A multi-root workspace still requires a folder choice. Mutating commands require an explicit confirmation for remote or custom Docker endpoints. Only one operation may run per folder. Reject untrusted workspaces.

## Configuration and launch

- Read `aevoComposer.project` from the selected folder's `.vscode/settings.json`. Use `aevo.compose.json` only if that setting is absent. Reject malformed settings without silently switching stacks. Keep both formats on the same schema and validator.
- Keep environment and mode IDs independent of display labels. Use configuration for names, profiles, URLs and waiting targets. Default Compose services start with the selected profiles. Reserve `["*"]` for explicitly requested all-profile modes and project-wide operations.
- Apply per-mode browser and readiness settings over project defaults. Respect explicit `false` and empty lists. Preserve the default browser policy `"ask"`. Pass the selected preset without modifying the source files.
- Keep progress visible in the status bar. Hiding or restoring details must leave the same operation running. Cancel interrupts the client. Running containers may remain. Release progress listeners and polling on every exit.
- Wait for Compose success and recheck any explicit service or replica targets. Require health when available. Exclude one-shot installers from long-running targets. Only a successful Start may open configured loopback URLs. In automatic mode open each distinct URL once in order.
- Run Docker with argument arrays. Keep secrets and raw Docker errors out of UI and logs. Preserve workspace file boundaries, local URL validation and project isolation.

## Extending the core

Start with an optional setting and a backward-compatible default. Document its scope, valid values, precedence, failure behavior and interaction with existing configurations. Add a synthetic example and tests for omission, overrides and invalid inputs. Avoid new prompts for projects that already specify everything needed. Separate project-specific details from extension code.

Before proposing incompatible behavior, describe the migration and rollback and get a maintainer decision. Keep this document, the [user guide](../README.md), both schemas and the tests in sync.

## Regression checks

Run `npm test` for command behavior, selection persistence, schema parity, progress, failure paths and browser policy. Run `npm run test:compose` with the disposable example on local Docker. Package the VSIX and follow the [editor checks](PUBLISHING.md) in both VS Code and Cursor. Include a fresh Stop, a hidden and restored startup notification and an automatic two-URL mode. Record mock and real-browser results separately.
