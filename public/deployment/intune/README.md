# Deploying Osprey with Microsoft Intune

This guide covers Chrome and Edge. To deploy to Firefox on Intune-managed devices, push the files in `../firefox/` as a
Win32 app or platform script.

Extension IDs: Chrome `jmnpibhfpmpfjhhkmpadlbgjnbhpjgnd`, Edge `nopglhplnghfhpniofkcopmhbjdonlgn`.

## Import the Osprey ADMX (recommended)

The ADMX template gives Intune a settings UI for every Osprey setting, for both Chrome and Edge.

1. In the Intune admin center, go to **Devices > Configuration > Import ADMX**, and import `../admx/Osprey.admx` with
   `../admx/en-US/Osprey.adml`.
2. Create a profile of type **Templates > Imported Administrative templates**.
3. Under **Osprey: Browser Protection**, set what you need in the **Google Chrome / Chromium** and **Microsoft Edge**
   branches. The values in the other templates, such as `../windows/osprey-chrome.reg`, are a good starting point.
4. Assign the profile to your device groups.

The settings take effect without any user action.

## Force-install the extension

Force-install is a browser policy, so set it alongside the Osprey settings.

- **Edge:** create a Settings Catalog profile, add **Microsoft Edge > Extensions > Control which extensions are
  installed silently**, and add `nopglhplnghfhpniofkcopmhbjdonlgn;https://edge.microsoft.com/extensionwebstorebase/v1/crx`.
- **Chrome:** import Google's Chrome ADMX, then under **Configure the list of force-installed apps and extensions** add
  `jmnpibhfpmpfjhhkmpadlbgjnbhpjgnd;https://clients2.google.com/service/update2/crx`.

## Custom OMA-URI (alternative)

Use this only if your tenant can't import ADMX templates.

1. Ingest the template once with a custom profile (**Templates > Custom**):
   - OMA-URI: `./Device/Vendor/MSFT/Policy/ConfigOperations/ADMXInstall/Osprey/Policy/OspreyAdmx`
   - Data type: String
   - Value: the full contents of `../admx/Osprey.admx`
2. Set each setting with an OMA-URI of the form `./Device/Vendor/MSFT/Policy/Config/Osprey~<category-path>~<PolicyName>`,
   using the category and policy names from the ADMX. The exact path depends on the imported template, so confirm it in
   `edge://policy` or `chrome://policy` after the first sync.

## Verify

On an enrolled device, open `edge://policy` or `chrome://policy`, reload policies, and filter for the extension ID. Each
setting should show the expected value with status OK.
