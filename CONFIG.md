# Configuring clone-to-plugin

Nothing to configure: no settings, no API keys.

## Dependency

The clone phase uses the installed **Perfect Web Clone** plugin (skill `perfect-web-clone` + tool `ob-plugin-perfect-web-clone-pwc`). Install it first; on first clone it auto-installs its pinned Python environment (5–10 minutes). The connect tool checks and reports the dependency in `status`.

Verify:

    ob-plugin-clone-to-plugin-connect status --slug example-com-app

`cloneDependency:true/false` and `installed:true/false` in one JSON line.

## Where generated apps land

Each wrapped clone becomes a plugin checkout under `~/plugins-create/<slug>/`, installed locally (`ob-plugin install --path`). Generated apps are local-only: author `local`, never published. A failed wrap cleans up its generated folder automatically and reports the output tail in `detail`, so you can retry the same slug immediately. To remove a wrapped app: `ob-plugin remove <slug>` then delete its checkout folder. Note: the wrapped page runs the source site's own scripts inside the app frame, as the original page did.

## Troubleshooting

- `cloneDependency:false` → the Clone Connector persona offers to install Perfect Web Clone from the marketplace (one decision card); approve once and the flow continues automatically. Manually: `ob-plugin install perfect-web-clone --yes`, then retry.
- Generated app fails validation → read the `validate` field in the tool's JSON output; the line names the file and fix.
- Page server does not start → the `detail` field carries the tail of the boot output; disk space and Node availability are the usual causes.
