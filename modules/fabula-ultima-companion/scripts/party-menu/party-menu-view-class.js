// Party Menu — Class view (decision 10): one character's class page. Each class registers its own page
// (shared/class-pages.js); this view draws the frame around it: nav bar, the character strip (Q / E), the page's
// tabs (Tab), its list window and its detail window. A character with more than one class page gets a page row.

import { esc, play, SND, kbd } from "./party-menu-ui.js";
import { who } from "./party-menu-view-gear.js";
import { pagesFor } from "../shared/class-pages.js";

function state(ctx) {
  const actor = ctx.actor();
  const v = ctx.S.v ?? (ctx.S.v = {});
  const pages = pagesFor(actor);
  if (!pages.some((p) => p.id === v.page)) { v.page = pages[0]?.id ?? null; v.pv = {}; v.tab = null; v.entered = false; }
  const page = pages.find((p) => p.id === v.page) ?? null;
  const tabs = page ? page.tabs(actor) : [];
  if (page && !tabs.some((t) => t.id === v.tab)) v.tab = tabs[0]?.id ?? null;
  return { actor, v, pages, page, tabs };
}

function apiOf(ctx, actor, v) {
  return {
    actor, pv: v.pv, tab: v.tab,
    render: () => ctx.render(), toast: (m) => ctx.toast(m), root: () => ctx.root(), busy: (b) => ctx.setBusy(b),
    setTab: (id) => { v.tab = id; },
    esc, play, SND, kbd,
  };
}

function ensureEntered(ctx) {
  const st = state(ctx);
  if (st.page && !st.v.entered) { st.v.entered = true; st.page.enter?.(apiOf(ctx, st.actor, st.v)); }
  return st;
}

export const classView = {
  id: "class",
  title: "Class",
  usesCharacter: true,

  enter(ctx) {
    const keep = ctx.S.v?.page;
    ctx.S.v = { page: keep ?? null, pv: {}, tab: null, entered: false };
    ensureEntered(ctx);
  },

  nav(ctx) {
    const { actor, v, page, tabs } = ensureEntered(ctx);
    if (!page) return { crumbs: [`Class · ${actor?.name ?? ""}`], actions: [] };
    const tab = tabs.find((t) => t.id === v.tab);
    const acts = (page.actions?.(apiOf(ctx, actor, v)) ?? []).filter((a) => !a.disabled);
    return { crumbs: [`${page.label}${tab ? ` · ${tab.label}` : ""}`], actions: acts.map((a) => ({ key: a.key, label: a.label, icon: a.icon })) };
  },

  render(ctx) {
    const { actor, v, pages, page, tabs } = ensureEntered(ctx);
    if (!actor) return `<div class="pm-win pm-empty">That character is gone.</div>`;
    let body, bodyClass = "";
    if (!page) {
      body = `<div class="pm-win pm-skills pm-bwide"><div class="pm-empty">${esc(actor.name)} has no class page yet. Classes with something to manage (a Pantry, a deck, a grimoire) get one here.</div></div>`;
    } else {
      const api = apiOf(ctx, actor, v);
      const pageRow = pages.length > 1 ? pages.map((p) => `<span class="pm-tab pm-hit ${p.id === page.id ? "is-on" : ""}" data-action="cls-page" data-id="${esc(p.id)}">${esc(p.label)}</span>`).join("") : "";
      const tabRow = `<div class="pm-tabs">${pageRow}${tabs.map((t) => `<span class="pm-tab pm-hit ${t.id === v.tab ? "is-on" : ""}" data-action="cls-tab" data-id="${esc(t.id)}">${esc(t.label)}</span>`).join("")}${tabs.length > 1 ? kbd("Tab") : ""}</div>`;
      // A page may draw its whole body (several windows: the Pilot Garage) in place of the list + detail pair.
      if (page.body) { body = page.body(api); bodyClass = page.bodyClass?.(api) ?? ""; } else
      body = `<div class="pm-win pm-skills fu-cls-${esc(page.id)}">${tabRow}<div class="pm-skill-list" style="display:block">${page.left(api)}</div></div>
        <div class="pm-win pm-detail fu-cls-${esc(page.id)}"><div class="pm-scroll" data-key="cls|${esc(actor.id)}|${esc(v.tab ?? "")}|${esc(page.detailKey?.(api) ?? "")}">${page.right(api)}</div></div>`;
      const over = page.overlay?.(api);
      v.picker = !!over;
      if (over) body += `<div class="fu-cls-over fu-cls-${esc(page.id)}">${over}</div>`;
      queueMicrotask(() => { if (ctx.isOpen()) page.mount?.(api); });
    }
    return `
      <div class="pm-ability">
        ${ctx.nav()}
        ${who(ctx, actor, "Class")}
        <div class="pm-ability-body${bodyClass ? ` ${esc(bodyClass)}` : ""}">${body}</div>
      </div>`;
  },

  key(ctx, k, ev) {
    const { actor, v, pages, page, tabs } = ensureEntered(ctx);
    if (page && page.key?.(apiOf(ctx, actor, v), k, ev)) return;
    if (k === "Escape") return ctx.back();
    if (k === "Tab" && tabs.length > 1) {
      const i = tabs.findIndex((t) => t.id === v.tab);
      v.tab = tabs[(i + (ev?.shiftKey ? -1 : 1) + tabs.length) % tabs.length].id;
      ctx.animate("tab"); play(SND.move, 0.45); ctx.render();
      return;
    }
    if (k === "q" || k === "Q" || k === "PageUp") return ctx.cycleCharacter(-1);
    if (k === "e" || k === "E" || k === "PageDown") return ctx.cycleCharacter(1);
    void pages;
  },

  async click(ctx, a, el, ev) {
    const { actor, v, page } = ensureEntered(ctx);
    if (a === "cls-tab") { if (v.tab !== el.dataset.id) { v.tab = el.dataset.id; ctx.animate("tab"); play(SND.move, 0.45); ctx.render(); } return; }
    if (a === "cls-page") { if (v.page !== el.dataset.id) { v.page = el.dataset.id; v.pv = {}; v.tab = null; v.entered = false; ensureEntered(ctx); play(SND.move, 0.45); ctx.render(); } return; }
    if (page) await page.click?.(apiOf(ctx, actor, v), a, el, ev);
  },

  hover(ctx, a, i) {
    const { actor, v, page } = ensureEntered(ctx);
    return !!page?.hover?.(apiOf(ctx, actor, v), a, i);
  },

  input(ctx, ev) {
    const { actor, v, page } = ensureEntered(ctx);
    page?.input?.(apiOf(ctx, actor, v), ev);
  },
};
