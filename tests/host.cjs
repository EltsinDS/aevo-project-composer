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
  console.log(
    "AEVO host activation and command registration passed",
    manifest.contributes.commands.length,
  );
};
