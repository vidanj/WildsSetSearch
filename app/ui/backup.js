// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * backup.js: save a backup file to the device, and read one back.
 *
 * UI edge (Blob download, file input). What goes in the file and how a file
 * is checked is core/userdata.js's job (makeBackup, readBackup); this
 * module only moves text between the app and a file the person chooses.
 * No network: the download is a local Blob URL, revoked right after.
 *
 * Entry points:
 *   downloadJson(fileName, value)
 *   pickTextFile(accept) -> Promise<string | null>   null when nothing was chosen
 *
 * Design: DOCS/PLAN.md "Tech stack" (Export / import), DOCS/IMPLEMENTATION.md M3d.
 */

/**
 * @param {string} fileName
 * @param {unknown} value
 */
export function downloadJson(fileName, value) {
  const blob = new Blob([JSON.stringify(value, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Opens the device's file picker and reads the chosen file as text.
 * @param {string} accept
 * @returns {Promise<string | null>}
 */
export function pickTextFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) resolve(null);
      else file.text().then(resolve, () => resolve(null));
    });
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}
