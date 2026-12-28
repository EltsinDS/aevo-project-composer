const vscode = require("vscode");
const assert = require("node:assert/strict");
const manifest = require("../package.json");

exports.run = async () => {
  const id = manifest.publisher + "." + manifest.name;
  const extension = vscode.extensions.getExtension(id);
  assert.ok(extension);
  await extension.activate();
  assert.ok(extension.isActive);
  const commands = await vscode.commands.getCommands(true);
  for (const { command } of manifest.contributes.commands)
    assert.ok(commands.includes(command), command);
  // The host fixture contains one or two synthetic workspace folders.
  if (process.env.AEVO_TEST_SETTINGS === "1") {
    const { folderSetting } = require(
      extension.extensionPath + "/out/extension",
    );
    const { readProject } = require(extension.extensionPath + "/out/plan");
    const folders = vscode.workspace.workspaceFolders;
    assert.ok(folders?.length);
    for (const folder of folders) {
      const setting = folderSetting(folder);
      const project = await readProject(folder.uri.fsPath, setting);
      assert.equal(project.project, folder.name);
      assert.equal(project.builds.size, 1);
      console.log("AEVO selected", folder.name);
    }
  }
  console.log(
    "AEVO host activation and command registration passed",
    manifest.contributes.commands.length,
  );
};
