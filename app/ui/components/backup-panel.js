// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * backup-panel.js: the Backup section (export and import), shown in Settings.
 *
 * UI edge. Everything the person enters (My gear, saved searches, saved
 * sets) lives only on this device, which the section says plainly.
 *   Export  downloads wilds-set-search-backup-YYYY-MM-DD.json (core
 *           makeBackup, format "wss-backup" version 2).
 *   Import  reads a file (core readBackup), asks before replacing anything,
 *           then says what came in, what was left out, and whether it could
 *           be saved. A version 1 file (gear only) replaces My gear and
 *           leaves saved items alone, and the confirmation says so.
 * The section also says when this device last exported a backup. Export
 * and Import both clear the export reminder (components/backup-reminder.js).
 * File handling is ui/backup.js; what goes in a file is core/userdata.js.
 *
 * Entry point: renderBackupPanel(ctx) -> HTMLElement (a group section)
 *
 * Design: DOCS/PLAN.md §4 (Storage, Saved), DOCS/IMPLEMENTATION.md M3d, M3e, M4a.
 */

import { makeBackup, readBackup } from "../../core/userdata.js";
import { plural } from "../../i18n/i18n.js";
import { APP_VERSION } from "../../version.js";
import { downloadJson, pickTextFile } from "../backup.js";
import { h } from "../dom.js";
import { bindToStore } from "../store.js";

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderBackupPanel(ctx) {
  const { t, locale, data, session } = ctx;
  const status = h("p", { class: "status", role: "status" });
  const last = h("p", { class: "meta" });
  const renderLast = () => {
    const at = session.get().backup.exportedAt;
    last.textContent = at
      ? t("backup.last", { date: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(at)) })
      : t("backup.never");
  };
  const ownedTotal = (/** @type {Record<string, number>} */ counts) => Object.values(counts).reduce((a, b) => a + b, 0);

  const exportAll = () => {
    const now = new Date().toISOString();
    const file = `wilds-set-search-backup-${now.slice(0, 10)}.json`;
    downloadJson(file, makeBackup({ gear: ctx.gear(), saved: session.get().saved, appVersion: APP_VERSION, gameVersion: data.gameVersion, exportedAt: now }));
    ctx.actions.backupExported(now);
    status.textContent = t("backup.exported", { file });
  };

  const importAll = async () => {
    const text = await pickTextFile("application/json,.json");
    if (text === null) return;
    const read = readBackup(text, data);
    if (!read.ok) {
      status.textContent = t(`err.${read.code}`);
      return;
    }
    if (!confirm(t(read.saved ? "backup.importConfirm" : "backup.importConfirmGear"))) return;
    const gearSaved = ctx.actions.setGear(read.gear);
    const savedSaved = read.saved ? ctx.actions.setSaved(read.saved) : true;
    ctx.actions.backupImported();
    const counts = {
      talismans: plural(t, locale, "backup.talismanCount", read.gear.talismans.length),
      decorations: plural(t, locale, "backup.decorationTotal", ownedTotal(read.gear.decorations)),
    };
    const parts = [
      read.saved
        ? t("backup.importedAll", {
            ...counts,
            searches: plural(t, locale, "backup.searchCount", read.saved.searches.length),
            sets: plural(t, locale, "backup.setCount", read.saved.sets.length),
          })
        : t("backup.imported", counts),
    ];
    if (read.skipped) parts.push(plural(t, locale, "backup.skipped", read.skipped));
    if (!gearSaved || !savedSaved) parts.push(t("backup.notSaved"));
    status.textContent = parts.join(" ");
  };

  const section = h(
    "section",
    { class: "group", "aria-labelledby": "backup-title" },
    h("h2", { class: "group-title", id: "backup-title" }, t("backup.title")),
    h("p", {}, t("backup.help")),
    last,
    h(
      "p",
      { class: "actions" },
      h("button", { type: "button", class: "button", onclick: exportAll }, t("backup.export")),
      h("button", { type: "button", class: "button", onclick: importAll }, t("backup.import")),
    ),
    status,
  );
  renderLast();
  bindToStore(section, session, renderLast);
  return section;
}
