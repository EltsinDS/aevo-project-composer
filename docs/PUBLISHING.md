# Publishing AEVO Project Composer

A VSIX is the installable archive. Visual Studio Marketplace is the public listing for VS Code. Installing a VSIX in a local profile does not publish it. The original extension and the AEVO listing are separate products for Marketplace purposes.

## Release a signed package through GitHub Actions

Use **Publish signed VSIX** on main. The inputs are the stable version without a leading v, the SHA-256 recorded during candidate review, and the destination (both, microsoft or open-vsx). Leave publish unchecked for a read-only rehearsal. It verifies a public, stable GitHub Release, tag commit, green source and workflow CI, exact VSIX digest, provenance and manifest. The workflow never builds the package. Create the GitHub release from the signed candidate and target its exact main commit first. Check the release download independently.

To send the same bytes to the stores, start a new run with publish checked. Review the verification summary and requested channels in GitHub before approving the marketplace environment. This approval is separate from candidate signing. Only the publish job can request an OIDC token. Both jobs check the artifact independently. If a single store fails, check both listings and retry only the missing store with a fresh dispatch and fresh approval. Re-running jobs is intentionally disabled. Never silently replace a version or downgrade users. Use a new reviewed patch for a correction.

Configure each store to trust only this repository, the exact workflow filename `publish.yml` and the GitHub environment `marketplace`. Require the owner as reviewer, disable administrator bypass, permit only the main branch and exclude tags. Removing the policy from either store revokes its trust. Review workflow changes before merging, including dependency lock changes under .github/publish. The toolchain pins minimatch to a fixed release beyond the advisory affecting the default vsce dependency. Reassess the override on vsce updates. No publishing token belongs in the repository or the server. Manual procedures below are for first registration or recovery.

## 1. Confirm the publisher

The owner registered **AEVO** with permanent publisher ID **aevo**. Use the existing [AEVO management page](https://marketplace.visualstudio.com/manage/publishers/aevo). Sign in with the owning Microsoft account and check the role before release. Do not register a second publisher.

The package ID is `aevo.aevo-project-composer`, formed from `publisher` and `name` in package.json. Confirm both fields in the extracted artifact. Users of the previous extension will need to install this package separately.

For a separate organization starting from scratch, open [Manage publishers](https://marketplace.visualstudio.com/manage), select **Create publisher**, choose a display name and permanent ID, and review the publisher agreement. Use your own registered identity when building a fork.

## 2. Prepare a release

- Confirm the MIT license and release branding. Update README, LICENSE and package.json together. Confirm rights for artwork, documentation and any dependencies. A public source repository is optional.
- Use the approved repository and support URLs if available. Check the example screenshot against the current UI. Set a new version and update CHANGELOG.md.
- Use a clean checkout, Node.js 22.15+ and npm. Packaging tools are development dependencies. The lockfile pins the tools. Review the minimatch override on each vsce upgrade. Never include a real workspace, settings export, private endpoint, login session or credential in the release.

```sh
npm ci --ignore-scripts
npm audit
npm test
npm run test:compose
npm run package
unzip -Z1 aevo-project-composer.vsix
unzip -p aevo-project-composer.vsix extension/package.json
shasum -a 256 aevo-project-composer.vsix
```

Check the publisher, name, engine and version. Inspect the archive against the allowlist. It should include compiled JavaScript, the manifest, schema, documentation and synthetic examples. Rebuild and repeat the checks after any change. Never disable secret scanning. The integration test starts a disposable local stack on ports 18765 and 18766 and requires Docker and the example image.

## 3. Test the exact artifact

Use a separate VS Code profile or a temporary user data directory and extensions directory. Select **Extensions → … → Install from VSIX…**. Open the example folder, review it and grant trust only to that copy. Check Start, Stop, Restart, Validate Configuration, and Show Services on dummy data. Test a cancelled selection, absent Docker, an invalid file, missing health checks and a restricted workspace. Confirm no secrets are present in Output. Test supported desktop and Remote SSH hosts before promising compatibility. Record the SHA-256 digest and test results.

## 4. Submit manually

1. In [Manage publishers](https://marketplace.visualstudio.com/manage), select the confirmed publisher. For the first release choose **New extension → Visual Studio Code**. For an update select the existing extension and **Update**.
2. Upload the reviewed VSIX. Confirm the publisher, version, listing and license before submitting. Account sign-in and acceptance of any terms belong to the publisher owner. Do not paste credentials into chat.
3. Wait for validation and verify the actual public listing, publisher ID, README, install and update in a fresh profile. Retain the approved VSIX, checksum and source revision.
4. For rollback, install the last trusted VSIX locally. For Marketplace users publish a corrected build with a higher version. Avoid deleting an extension to rename it. Review Microsoft's removal and name reservation policy first.

The separate CI workflow checks the package without uploading it. See [Marketplace Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) and [Open VSX Trusted Publishing](https://github.com/eclipse-openvsx/openvsx/blob/main/cli/README.md#trusted-publishing).

## 5. Publish the same VSIX to Open VSX

The Open VSX registry distributes extensions to compatible editors. Its publisher registration and credentials are independent of Microsoft. Follow the [Open VSX publishing guide](https://github.com/eclipse-openvsx/openvsx/wiki/Publishing-Extensions) to link GitHub and Eclipse and review the publisher agreement. The publisher owner completes these steps. Check that the account owns the namespace matching the manifest. Create it only on first registration.

Provide a short-lived access token through `OVSX_PAT` using a local secret prompt or a protected environment. Keep it out of command history, files, release artifacts and logs. With the Open VSX CLI installed, verify namespace access and publish the exact reviewed artifact.

```sh
ovsx verify-pat aevo
ovsx publish aevo-project-composer.vsix
```

Check the version in the [Open VSX API](https://open-vsx.org/api/aevo/aevo-project-composer). Confirm installation by ID in a clean Cursor profile once the editor catalog indexes it. A successful VSIX install only tests the package. Record the registry result separately. Revoke one-time tokens after release. If a registry is delayed, check its status before retrying.

## References

[Microsoft publishing guide](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) · [Manifest reference](https://code.visualstudio.com/api/references/extension-manifest) · [Workspace Trust](https://code.visualstudio.com/api/extension-guides/workspace-trust) · [Compose interpolation](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/) · [Compose profiles](https://docs.docker.com/compose/how-tos/profiles/)
