# Removal protection

Osprey has no setting that stops users from disabling or removing it, because an extension can't enforce that about
itself. The browser's force-install policy does it instead. A force-installed extension installs automatically, and
users can't disable or remove it.

## Chromium browsers (Chrome, Chromium, Edge, Brave, Vivaldi)

Set `ExtensionInstallForcelist`, or `ExtensionSettings` with `installation_mode: force_installed`, under the same policy
root the browser reads Osprey's settings from (see the table in `README.md`).

Each `ExtensionInstallForcelist` entry is `<extension ID>;<update URL>`:

| Browser                 | Entry                                                                                |
|-------------------------|--------------------------------------------------------------------------------------|
| Chrome, Brave, Vivaldi  | `jmnpibhfpmpfjhhkmpadlbgjnbhpjgnd;https://clients2.google.com/service/update2/crx`     |
| Edge                    | `nopglhplnghfhpniofkcopmhbjdonlgn;https://edge.microsoft.com/extensionwebstorebase/v1/crx` |

For example, as a Linux policy file for Chrome:

```json
{
  "ExtensionInstallForcelist": [
    "jmnpibhfpmpfjhhkmpadlbgjnbhpjgnd;https://clients2.google.com/service/update2/crx"
  ]
}
```

The macOS profiles in `macos/` already force-install the extension.

## Firefox

Set `ExtensionSettings` in `policies.json` with `installation_mode: force_installed` and an `install_url` pointing to the
signed add-on. `firefox/policies.json` already does this.

## What it doesn't cover

Force-install stops removal from inside the browser. It doesn't stop a local administrator from removing the policy,
uninstalling the browser, or using another browser. Handle those by limiting admin rights and controlling which browsers
are allowed. To catch devices where Osprey was removed anyway, turn on outbound reporting: a device that stops sending
heartbeats shows as silent in the Osprey Management Console, or in your own receiver's alerts.
