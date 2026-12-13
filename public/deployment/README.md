# Osprey deployment templates

Ready-to-push configuration for deploying Osprey: Browser Protection to managed browsers on Windows, macOS, and Linux.
Every template carries the same example configuration. Replace the placeholders, such as `example.example` domains and
`REPLACE-WITH-...` tokens, before you deploy.

Managing a fleet? With the [Osprey Management Console](https://console.osprey.ac), the templates only
need to force-install the extension, and the console handles settings, dashboards, alerts, and reports. See
[plans and pricing](https://osprey.ac/pricing/).

## Extension IDs

| Store                                               | Extension ID                       |
|-----------------------------------------------------|------------------------------------|
| Chrome Web Store (Chrome, Chromium, Brave, Vivaldi) | `jmnpibhfpmpfjhhkmpadlbgjnbhpjgnd` |
| Microsoft Edge Add-ons                              | `nopglhplnghfhpniofkcopmhbjdonlgn` |
| Firefox Add-ons                                     | `osprey@foulest.net`               |

## Files

| Path                                              | Use                                                                    |
|---------------------------------------------------|------------------------------------------------------------------------|
| `admx/Osprey.admx`, `admx/en-US/Osprey.adml`      | Group Policy template for Chrome and Edge, with a UI for every setting |
| `intune/README.md`                                | Deploying to Chrome and Edge with Microsoft Intune                     |
| `macos/*.mobileconfig`                            | macOS profiles for Chrome and Edge (settings and force-install)        |
| `macos/*.plist`                                   | The Chrome settings as a plain plist, for MDMs that take one           |
| `linux/*.json`                                    | Linux policy files for Chrome, Chromium, and Edge                      |
| `firefox/managed-storage/osprey@foulest.net.json` | Firefox managed-storage manifest                                       |
| `firefox/policies.json`                           | Firefox enterprise policy (settings and force-install)                 |
| `windows/*.reg`                                   | Registry files for Chrome, Edge, and the Firefox manifest location     |
| `tamper-protection.md`                            | How to stop users from removing the extension                          |

## Quick start

- **Windows with Group Policy:** copy `admx/Osprey.admx` to `\\<domain>\SYSVOL\<domain>\Policies\PolicyDefinitions\`
  and `admx/en-US/Osprey.adml` to its `en-US` subfolder, then set the policies under Computer Configuration. To test on
  one machine, edit and import `windows/osprey-chrome.reg` or `windows/osprey-edge.reg`.
- **Windows with Intune:** follow `intune/README.md`.
- **macOS:** edit the matching `macos/*.mobileconfig` and deploy it through your MDM.
- **Linux:** copy the matching `linux/*.json` file to the directory in its name, as `osprey.json`. For example,
  `linux/chrome-etc-opt-chrome-policies-managed-osprey.json` goes to `/etc/opt/chrome/policies/managed/osprey.json`.
- **Firefox:** deploy `firefox/managed-storage/osprey@foulest.net.json` or `firefox/policies.json` to the locations
  below.

The extension picks up managed settings without a restart. To confirm they applied, open `chrome://policy`,
`edge://policy`, `brave://policy`, or `vivaldi://policy` in Chromium browsers, or `about:policies` in Firefox.

## Where each browser reads settings

Applying settings to the wrong path is the most common reason a deployment works on some browsers and not others.

### Chromium browsers

All Chromium browsers read the same settings, each under its own path:

- **Windows:** `<registry root>\3rdparty\extensions\<extension ID>\policy`. Use `HKCU` in place of `HKLM` to test for
  one user.
- **macOS:** the preference domain `<domain>.extensions.<extension ID>`.
- **Linux:** a `3rdparty.extensions.<extension ID>` block in a JSON file in the managed directory.

| Browser  | Windows registry root                        | macOS domain            | Linux managed directory             |
|----------|----------------------------------------------|-------------------------|-------------------------------------|
| Chrome   | `HKLM\SOFTWARE\Policies\Google\Chrome`       | `com.google.Chrome`     | `/etc/opt/chrome/policies/managed/` |
| Chromium | `HKLM\SOFTWARE\Policies\Chromium`            | `org.chromium.Chromium` | `/etc/chromium/policies/managed/`   |
| Edge     | `HKLM\SOFTWARE\Policies\Microsoft\Edge`      | `com.microsoft.Edge`    | `/etc/opt/edge/policies/managed/`   |
| Brave    | `HKLM\SOFTWARE\Policies\BraveSoftware\Brave` | `com.brave.Browser`     | `/etc/brave/policies/managed/`      |
| Vivaldi  | `HKLM\SOFTWARE\Policies\Vivaldi`             | `com.vivaldi.Vivaldi`   | `/etc/vivaldi/policies/managed/`    |

Brave installs Osprey from the Chrome Web Store, so it uses the Chrome extension ID. Vivaldi's policy support is partial
and varies by version, so check `vivaldi://policy` before relying on it.

### Firefox

Firefox doesn't read Chromium settings. It takes the same setting names in either of two files.

The **managed-storage manifest** (`osprey@foulest.net.json`, with `name` set to the extension ID, `type` set to
`storage`, and the settings in `data`) goes here:

| OS      | Location                                                                                                          |
|---------|-------------------------------------------------------------------------------------------------------------------|
| Windows | Any path, set as the default value of `HKLM\SOFTWARE\Mozilla\ManagedStorage\osprey@foulest.net` (see `windows/osprey-firefox-managed-storage.reg`) |
| macOS   | `/Library/Application Support/Mozilla/ManagedStorage/osprey@foulest.net.json`                                     |
| Linux   | `/usr/lib/mozilla/managed-storage/osprey@foulest.net.json`, or `~/.mozilla/managed-storage/` for one user         |

The **enterprise policy file** (`policies.json`, with the settings under `policies.3rdparty.Extensions.osprey@foulest.net`)
goes here:

| OS      | Location                                                                                                              |
|---------|-----------------------------------------------------------------------------------------------------------------------|
| Windows | `<install dir>\distribution\policies.json`, or string values under `HKLM\SOFTWARE\Policies\Mozilla\Firefox\3rdparty\Extensions\osprey@foulest.net` |
| macOS   | `Firefox.app/Contents/Resources/distribution/policies.json`                                                           |
| Linux   | `/etc/firefox/policies/policies.json`, or `<install dir>/distribution/policies.json`                                  |

Use the managed-storage manifest if you set `ManagedAllowlist`, `ManagedBlocklist`, or `ManagedProviderSettings`.
Through the Windows registry, Firefox passes lists and objects to the extension as strings, which it can't use.

## Force-install

These templates can't stop users from removing the extension; that takes the browser's own force-install policy. The
macOS profiles and `firefox/policies.json` already include it. See `tamper-protection.md` for the other browsers.
