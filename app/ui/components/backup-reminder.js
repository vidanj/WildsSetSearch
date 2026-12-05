// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * backup-reminder.js: a quiet line saying there are changes not yet backed up.
 *
 * UI edge. Shown on My gear and Saved while the session's backup state says
 * something changed since the last export or import (core/userdata.js
 * readBackupState; main.js marks changes when gear or saved items are
 * saved). It links to Backup in Settings and disappears after an export or
 * import. It is a line, not a banner or a dialog, so it never interrupts.
 *
 * Entry point: renderBackupReminder(ctx) -> HTMLElement
 *
 * Design: DOCS/PLAN.md § Risks (the browser clears stored data), DOCS/IMPLEMENTATION.md M4a.
 */

import { h } from "../dom.js";
import { hrefFor } from "../router.js";
import { bindToStore } from "../store.js";

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderBackupReminder(ctx) {
  const { t, session } = ctx;
  const line = h("p", { class: "reminder" }, t("backup.reminder"), " ", h("a", { href: hrefFor("settings") }, t("backup.reminderLink")));
  const refresh = () => (line.hidden = !session.get().backup.changed);
  refresh();
  bindToStore(line, session, refresh);
  return line;
}
