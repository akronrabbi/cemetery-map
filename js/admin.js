import { ADMIN_API_BASE } from "./config.js";

import { downloadButtons, bindDownloads } from "./admin-downloads.js";

const sessionKey = "cemeteryAdminSession";
const fields = {
  nameEn: "Name (English)", nameHe: "Name (Hebrew)", birth: "Birth", death: "Death",
  deathHe: "Hebrew date of death", findagraveDates: "Find a Grave dates", notes: "Notes"
};
const statuses = ["occupied", "open", "reserved", "unknown"];
const expiredMessage = "Your session expired. Please sign in again.";
const networkMessage = "Could not reach the server. Try again.";
let overridesPromise;
let reservationsPromise;
let expiryTimer;
let checkedToken;

function expiry(value) {
  if (typeof value === "number") return value < 1e12 ? value * 1000 : value;
  return Date.parse(value);
}

function allowsEditorFrame() {
  if (window.parent === window) return true;
  const page = p => p.replace(/\/index\.html$/, '/');
  try {
    // Same-origin parent: only the very same page path is allowed; never fall back to the referrer.
    return page(window.parent.location.pathname) === page(location.pathname);
  } catch { /* Cross-origin parent. */ }
  try {
    const origins = location.ancestorOrigins ? Array.from(location.ancestorOrigins) : [new URL(document.referrer).origin];
    return origins.length > 0 && origins.every(o => {
      const u = new URL(o);
      return u.protocol === 'https:' && !u.port &&
        (u.hostname === 'akronshul.com' || u.hostname.endsWith('.akronshul.com'));
    });
  } catch { return false; }
}

const editorAllowed = allowsEditorFrame();

function session() {
  if (!editorAllowed) return null;
  try {
    const value = JSON.parse(sessionStorage.getItem(sessionKey));
    if (value?.token && expiry(value.expiresAt) > Date.now()) return value;
    if (value) sessionStorage.removeItem(sessionKey);
  } catch { /* Storage may be unavailable. */ }
  return null;
}

export function isAdmin() {
  return Boolean(session());
}

export function loadOverrides(refresh = false, required = false) {
  if (refresh || !overridesPromise) overridesPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const suffix = refresh || isAdmin() ? "?t=" + Date.now() : "";
      const res = await fetch(ADMIN_API_BASE + "/overrides" + suffix, { signal: controller.signal });
      if (res.status === 200) {
        const body = await res.json();
        if (Array.isArray(body.overrides)) return body.overrides;
      }
    } finally { clearTimeout(timer); }
    throw new Error("Could not load current edits.");
  })();
  return required ? overridesPromise : overridesPromise.catch(() => []);
}

export async function loadReservations(refresh = false) {
  const token = session()?.token;
  if (!token || refresh) reservationsPromise = undefined;
  if (!token) return new Map();
  if (!reservationsPromise) reservationsPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch(ADMIN_API_BASE + "/reservations", {
        headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: controller.signal
      });
      if (response.ok) {
        const { reservations } = await response.json();
        return new Map(reservations.map(({ plotId, reservedFor }) => [plotId, reservedFor]));
      }
    } catch { /* Reservation details are optional. */ }
    finally { clearTimeout(timer); }
    return new Map();
  })();
  const pending = reservationsPromise;
  const map = await pending;
  return pending === reservationsPromise && session()?.token === token ? map : new Map();
}

export function applyReservations(source, map) {
  if (isAdmin()) {
    for (const plot of source.plots) {
      if (map.has(plot.id)) plot.reservedFor = map.get(plot.id);
    }
  }
  return source;
}

// Each call receives freshly parsed static data.
export function mergeOverrides(source, overrides) {
  if (!overrides.length) return source;
  const plots = new Map(source.plots.map(plot => [plot.id, plot]));
  const people = new Map(source.people.map(person => [person.id, person]));
  const editedPlots = new Set();
  for (const { plotId, recordId, data } of overrides) {
    const plot = plots.get(plotId);
    if (!plot || !data) continue;
    editedPlots.add(plot);
    if (recordId === "") {
      if (statuses.includes(data.status)) plot.status = data.status;
      if (typeof data.notes === "string") plot.notes = data.notes;
      continue;
    }
    let person = people.get(recordId);
    if (person && person.plotId !== plotId) continue;
    if (data.removed === true) {
      plot.personIds = plot.personIds.filter(id => id !== recordId);
      people.delete(recordId);
      continue;
    }
    if (!person) {
      if (!/^N[a-z0-9]{6,16}$/.test(recordId)) continue;
      person = { id: recordId, plotId };
      people.set(recordId, person);
      plot.personIds.push(recordId);
    }
    for (const key of Object.keys(fields)) {
      if (typeof data[key] === "string") person[key] = data[key];
      else if (!(key in person)) person[key] = "";
    }
  }
  for (const plot of editedPlots) {
    if (plot.status === "open" && plot.personIds.some(id => people.get(id)?.nameEn?.trim())) {
      plot.status = "occupied";
    }
  }
  source.people = [...people.values()];
  return source;
}

function signOut() {
  reservationsPromise = undefined;
  sessionStorage.removeItem(sessionKey);
  clearTimeout(expiryTimer);
  checkedToken = null;
  document.querySelector(".admin-bar")?.remove();
  document.body.classList.remove("admin-active");
}

export function bindAdminBar(onChange) {
  const value = session();
  clearTimeout(expiryTimer);
  document.querySelector(".admin-bar")?.remove();
  document.body.classList.toggle("admin-active", Boolean(value));
  if (!value) return;
  const bar = document.createElement("aside");
  bar.className = "admin-bar";
  bar.innerHTML = '<strong>Admin mode</strong><button class="admin-button" type="button">Sign out</button>' + downloadButtons();
  document.body.append(bar);
  const logout = () => { signOut(); onChange(); };
  bar.querySelector("button").onclick = logout;
  bindDownloads(bar);
  function expire() {
    const dialog = document.querySelector(".admin-dialog");
    signOut();
    if (dialog) showExpired(dialog);
    onChange();
  }
  expiryTimer = setTimeout(() => {
    if (isAdmin()) bindAdminBar(onChange);
    else expire();
  }, Math.min(2147483647, expiry(value.expiresAt) - Date.now()));
  if (checkedToken !== value.token) {
    checkedToken = value.token;
    fetch(ADMIN_API_BASE + "/session", { headers: { Authorization: "Bearer " + value.token } })
      .then(res => { if (res.status === 401 && session()?.token === value.token) expire(); })
      .catch(() => { /* A connection failure does not invalidate an unexpired session. */ });
  }
}

export function adminPage() {
  if (!editorAllowed) return '<main class="admin-card"><p>Open this page directly to use the admin editor.</p></main>';
  const value = session();
  return '<main class="admin-card">' + (value ? `
    <h1>Signed in as admin</h1><p>Session expires at ${new Date(expiry(value.expiresAt)).toLocaleString()}.</p>
    <p>Open any plot on the map or a name, then tap Edit.</p>
    <a href="#/overview">Go to the map</a> <button class="admin-button" data-logout>Sign out</button><p>${downloadButtons()}</p>` : `
    <h1>Admin sign in</h1>
    <form class="admin-login"><label for="admin-code">Access code</label>
      <div class="admin-code-row"><input id="admin-code" class="admin-input" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" required>
        <button type="button" class="admin-button" aria-controls="admin-code" aria-pressed="false">Show</button></div>
      <p role="alert"></p><button class="admin-primary" type="submit">Sign in</button>
    </form>`) + "</main>";
}

export function bindAdminPage(render) {
  if (!editorAllowed) return;
  const logout = document.querySelector("[data-logout]");
  if (logout) {
    bindDownloads(logout.closest(".admin-card"));
    logout.onclick = () => { signOut(); render(); };
    return;
  }
  const form = document.querySelector(".admin-login");
  const input = form.querySelector("input");
  const toggle = form.querySelector("[type=button]");
  toggle.onclick = () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    toggle.textContent = show ? "Hide" : "Show";
    toggle.setAttribute("aria-pressed", String(show));
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = form.querySelector("[type=submit]");
    if (submit.disabled) return;
    const alert = form.querySelector("[role=alert]");
    alert.textContent = "";
    submit.disabled = true;
    submit.textContent = "Signing in...";
    try {
      const res = await fetch(ADMIN_API_BASE + "/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: input.value })
      });
      if (res.status === 401) alert.textContent = "That access code is not correct.";
      else if (res.status === 429) {
        const minutes = Math.max(1, Math.ceil((await res.json()).retryAfterSec / 60));
        alert.textContent = `Too many attempts. Try again in ${minutes} minutes.`;
      } else if (res.ok) {
        const { token, expiresAt } = await res.json();
        if (!token || !(expiry(expiresAt) > Date.now())) throw Error();
        if (form.isConnected) {
          sessionStorage.setItem(sessionKey, JSON.stringify({ token, expiresAt }));
          location.hash = "#/overview";
        }
      } else alert.textContent = (await res.json()).detail || "Sign in failed.";
    } catch { alert.textContent = networkMessage; }
    finally { submit.disabled = false; submit.textContent = "Sign in"; }
  };
}

function showExpired(dialog) {
  if (!dialog.isConnected) return;
  dialog.remove();
  const notice = document.createElement("dialog");
  notice.className = "admin-dialog";
  notice.setAttribute("aria-label", "Session expired");
  notice.innerHTML = `<form method="dialog" class="admin-scroll"><p role="alert">${expiredMessage}
    <a href="#/admin">Sign in</a></p><button class="admin-button">Close</button></form>`;
  notice.querySelector("a").onclick = () => notice.close();
  notice.onclose = () => notice.remove();
  document.body.append(notice);
  notice.showModal();
}

async function writeRecord(path, payload) {
  const token = session()?.token;
  const expired = () => Object.assign(new Error(expiredMessage), { expired: true });
  if (!token) throw expired();
  const res = await fetch(ADMIN_API_BASE + path, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (res.status === 401) throw expired();
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    throw new Error(detail || "Could not save changes.");
  }
}

export async function openEditor(plot, people, refresh, render) {
  const overrides = (await loadOverrides()).filter(record => record.plotId === plot.id);
  if (!isAdmin()) return render();
  const dialog = document.createElement("dialog");
  dialog.className = "admin-dialog";
  dialog.setAttribute("aria-labelledby", "admin-heading");
  dialog.innerHTML = `<form class="admin-form">
    <div class="admin-scroll"><h2 id="admin-heading"></h2>
      <fieldset class="admin-fields"><div class="admin-records"></div>
      <button type="button" class="admin-button" data-add>Add a name</button>
      <p class="admin-private-note" data-reserved-hint>Names on reserved plots are admin-only: use Reserved for.</p></fieldset></div>
    <div class="admin-actions"><div role="alert"></div><span role="status"></span>
      <button type="submit" class="admin-primary">Save</button>
      <button type="button" class="admin-button" data-cancel>Cancel</button></div></form>`;
  dialog.querySelector("h2").textContent = "Edit plot " + plot.id;
  const form = dialog.querySelector("form");
  const container = form.querySelector(".admin-records");
  const alert = form.querySelector("[role=alert]");
  const status = form.querySelector("[role=status]");
  const save = form.querySelector("[type=submit]");
  const cancel = form.querySelector("[data-cancel]");
  const records = new Map();
  const newRecords = new Set();
  let savedReservation = plot.reservedFor || "";
  let busy = false;
  let changed = false;

  function addRecord(id, values, title) {
    const group = document.createElement("fieldset");
    group.className = "admin-record";
    const legend = document.createElement("legend");
    legend.textContent = title;
    group.append(legend);
    const controls = {};
    const labels = id ? { ...fields, removed: "Remove from this plot" } : { status: "Status", reservedFor: "Reserved for (visible to admins only)", notes: "Notes (shown publicly)" };
    for (const [key, caption] of Object.entries(labels)) {
      const label = document.createElement("label");
      label.textContent = caption;
      const tag = key === "status" ? "select" : key === "notes" ? "textarea" : "input";
      const control = document.createElement(tag);
      control.className = "admin-input";
      if (key === "status") {
        for (const s of statuses) control.add(new Option(s[0].toUpperCase() + s.slice(1), s));
      }
      if (key === "removed") {
        control.type = "checkbox";
        control.checked = Boolean(values.removed);
      } else {
        control.value = values[key] ?? "";
        if (tag !== "select") control.maxLength = key === "notes" ? 2000 : 300;
      }
      if (key === "nameHe") control.dir = "rtl";
      controls[key] = control;
      label.append(control);
      group.append(label);
    }
    const read = () => Object.fromEntries(Object.entries(controls).filter(([key]) => key !== "reservedFor").map(([key, input]) =>
      [key, key === "removed" ? input.checked : input.value]));
    records.set(id, { controls, group, read, original: JSON.stringify(read()) });
    container.append(group);
    if (overrides.some(item => item.recordId === id)) addRevert(group, id);
    return group;
  }

  function addRevert(group, id) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "admin-revert";
    button.textContent = "Revert to original";
    button.onclick = () => {
      const dirty = reservation.value !== savedReservation || [...records.values()].some(record => JSON.stringify(record.read()) !== record.original);
      const question = dirty ? "Revert this record and discard unsaved form changes?" : "Revert this record to its original data?";
      if (confirm(question)) persist([[id, null]]);
    };
    group.append(button);
  }

  async function persist(entries, reservedFor) {
    if (busy) return;
    busy = true;
    alert.textContent = "";
    status.textContent = "Saving...";
    form.querySelector(".admin-fields").disabled = save.disabled = cancel.disabled = true;
    async function saveRecord([id, data]) {
      await writeRecord("/plot", { plotId: plot.id, recordId: id, data });
      changed = true;
      newRecords.delete(id);
      if (data) records.get(id).original = JSON.stringify(data);
    }
    try {
      if (entries[0]?.[0] === "") await saveRecord(entries.shift());
      if (reservedFor !== undefined && reservedFor !== savedReservation) {
        await writeRecord("/reservation", { plotId: plot.id, reservedFor: reservedFor || null });
        savedReservation = reservedFor;
        changed = true;
      }
      for (const entry of entries) await saveRecord(entry);
      await refresh();
      changed = false;
      dialog.close();
      await render();
      const notice = document.createElement("span");
      notice.setAttribute("role", "status");
      notice.textContent = "Saved";
      document.querySelector(".admin-bar")?.append(notice);
    } catch (error) {
      status.textContent = "";
      if (error.expired || !isAdmin()) { signOut(); showExpired(dialog); await render(); return; }
      if (changed) {
        await refresh();
        if (!dialog.isConnected) await render();
      }
      alert.textContent = error instanceof TypeError ? networkMessage : error.message;
      form.querySelector(".admin-fields").disabled = save.disabled = false;
    } finally { busy = false; cancel.disabled = false; }
  }

  addRecord("", plot, "Plot");
  const { status: plotStatus, reservedFor: reservation } = records.get("").controls;
  const add = form.querySelector("[data-add]");
  function updateStatus() {
    const reserved = plotStatus.value === "reserved";
    reservation.parentElement.hidden = !reserved;
    add.hidden = reserved;
    form.querySelector("[data-reserved-hint]").hidden = !reserved;
  }
  plotStatus.onchange = updateStatus;
  updateStatus();
  for (const person of people) addRecord(person.id, person, person.nameEn || person.id);
  for (const record of overrides.filter(record => record.data?.removed)) {
    const group = document.createElement("p");
    group.textContent = (record.data.nameEn || record.recordId) + " - ";
    addRevert(group, record.recordId);
    container.append(group);
  }
  add.onclick = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    const id = "N" + Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
    newRecords.add(id);
    addRecord(id, {}, "New name").querySelector("input").focus();
  };
  form.onsubmit = event => {
    event.preventDefault();
    const reserved = plotStatus.value === "reserved";
    if (reserved && newRecords.size) {
      const names = [...newRecords].map(id => records.get(id).read())
        .filter(data => !data.removed).map(data => data.nameEn.trim()).filter(Boolean);
      reservation.value = [reservation.value.trim(), ...names].filter(Boolean).join("; ");
      for (const id of newRecords) {
        records.get(id).group.remove();
        records.delete(id);
      }
      newRecords.clear();
    }
    if (reserved && reservation.value.length > 300) {
      alert.textContent = "Reserved for must be 300 characters or fewer.";
      reservation.focus();
      return;
    }
    const entries = [];
    for (const [id, record] of records) {
      const data = record.read();
      if (JSON.stringify(data) !== record.original) entries.push([id, data]);
    }
    persist(entries, reserved ? reservation.value.trim() : undefined);
  };
  cancel.onclick = () => dialog.close();
  dialog.oncancel = event => { if (busy) event.preventDefault(); };
  dialog.onclose = async () => {
    dialog.remove();
    if (changed || !isAdmin()) await render();
  };
  document.getElementById("app").append(dialog);
  dialog.showModal();
}
