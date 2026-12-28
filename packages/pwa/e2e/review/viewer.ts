type Source = "main" | "base" | "previous";

interface Item {
  id: string;
  group: string;
  title: string;
  mode: string;
  main: string | null;
  base: string | null;
  previous: string | null;
  candidate: string | null;
}

interface Note {
  version: string;
  parent: string;
  pending: boolean;
  text: string;
  done: boolean;
  before: Source;
  original: string;
  candidate: string;
  image: string | null;
  reference: string | null;
}

interface Settings {
  id: string;
  before: Source;
  theme: string;
  filter: string;
  search: string;
  changed: boolean;
  view: string;
  zoom: boolean;
  top: number;
  left: number;
  list: number;
}

function element<T extends HTMLElement>(selector: string) {
  const node = document.querySelector<T>(selector);

  if (!node) throw new Error(selector);

  return node;
}

const {
  items,
  revisions,
  images,
  icons,
}: {
  items: Item[];
  revisions: Record<Source | "candidate", string>;
  icons: Record<string, string>;
  images: Record<string, string>;
} = JSON.parse(element("#data").textContent);

const prefix = "trizum-review-v2/" + location.pathname;

function icon(name: string) {
  const svg = new DOMParser().parseFromString(icons[name], "image/svg+xml").documentElement;
  svg.setAttribute("aria-hidden", "true");

  return document.importNode(svg, true);
}

function setIcon(node: HTMLElement, name: string) {
  node.dataset.icon = name;
  node.replaceChildren(icon(name));
}

for (const node of document.querySelectorAll<HTMLElement>("[data-icon]"))
  setIcon(node, node.dataset.icon!);

const nav = element("nav"),
  stage = element("section"),
  note = element<HTMLTextAreaElement>("#note"),
  approve = element<HTMLButtonElement>("#approve"),
  save = element("#save");

const search = element<HTMLInputElement>("#search"),
  changed = element<HTMLInputElement>("#changed");

const entries = new Map<string, Note>();

const state: Settings = {
  id: "dark/party-menu",
  before: "main",
  theme: "dark",
  filter: "all",
  search: "",
  changed: false,
  view: "pair",
  zoom: false,
  top: 0,
  left: 0,
  list: 0,
};

let persistent = true;

try {
  Object.assign(state, JSON.parse(localStorage.getItem(prefix + "settings") ?? "{}"));

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);

    if (key?.startsWith(prefix + "note/"))
      entries.set(
        key.slice((prefix + "note/").length),
        JSON.parse(localStorage.getItem(key) ?? "null"),
      );
  }
} catch {
  persistent = false;
}

function store(key: string, value: Settings | Note) {
  try {
    localStorage.setItem(prefix + key, JSON.stringify(value));
  } catch {
    persistent = false;
  }
}

function hasNote(item: Item) {
  return Boolean(entries.get(item.id)?.text.trim());
}

function stale(item: Item) {
  const entry = entries.get(item.id);

  return (
    entry &&
    (entry.done || hasNote(item)) &&
    (entry.image !== item.candidate || entry.reference !== item[entry.before])
  );
}

function approved(item: Item) {
  return Boolean(entries.get(item.id)?.done && !stale(item));
}

function reviewed(item: Item) {
  return approved(item) || (hasNote(item) && !stale(item));
}

function decision(item: Item) {
  if (stale(item)) return "Re-review";

  if (approved(item)) return hasNote(item) ? "Approved · minor changes" : "Approved";

  return hasNote(item) ? "Needs changes" : "Unreviewed";
}

function showDecision(item?: Item) {
  const active = Boolean(item && approved(item));
  approve.setAttribute("aria-pressed", String(active));
  approve.title = active ? "Undo approval" : "Approve this item";
  element("#approval").textContent = active ? "Approved" : "Approve";
  element("#decision").textContent = item ? decision(item) : "";
}

function differs(item: Item) {
  return item.candidate !== item[state.before];
}

function gap(item: Item) {
  return !item.candidate || !item[state.before];
}

function matches(item: Item) {
  if (item.mode !== state.theme || (state.changed && !differs(item))) return false;

  if (
    !(item.title + " " + item.id + " " + item.group)
      .toLowerCase()
      .includes(state.search.toLowerCase())
  )
    return false;

  switch (state.filter) {
    case "open":
      return !reviewed(item);
    case "done":
      return reviewed(item);
    case "approved":
      return approved(item);
    case "minor":
      return approved(item) && hasNote(item);
    case "changes":
      return reviewed(item) && !approved(item);
    case "notes":
      return Boolean(entries.get(item.id)?.text.trim());
    case "again":
      return stale(item);
    case "gap":
      return gap(item);
    default:
      return true;
  }
}

let visible: Item[] = [];

function list() {
  const previous = nav.scrollTop;
  visible = items.filter(matches);
  nav.replaceChildren();
  let group = "";

  for (const item of visible) {
    if (item.group !== group) {
      group = item.group;
      const heading = document.createElement("strong");
      heading.textContent = group;
      nav.append(heading);
    }

    const link = document.createElement("a");
    link.href = "#" + item.id;
    link.setAttribute("aria-current", String(item.id === state.id));
    link.textContent = item.title;
    const status = document.createElement("span");

    if (stale(item)) status.append(icon("refresh-cw"));
    else if (approved(item)) status.append(icon("circle-check"));

    if (hasNote(item)) status.append(icon("message-square"));

    if (gap(item)) status.append(icon("circle-dashed"));
    else if (differs(item)) {
      const dot = document.createElement("i");
      dot.className = "dot";
      status.append(dot);
    }

    status.setAttribute(
      "aria-label",
      [
        decision(item),
        entries.get(item.id)?.text ? "Feedback" : "",
        gap(item) ? "Unpaired" : differs(item) ? "Changed" : "",
      ]
        .filter(Boolean)
        .join(", "),
    );
    link.append(status);
    link.onclick = (event) => {
      event.preventDefault();
      select(item.id);
    };

    nav.append(link);
  }

  if (!visible.length) nav.textContent = "No matches. Clear filters to see more.";
  nav.scrollTop = previous;
  const themeItems = items.filter((item) => item.mode === state.theme);
  const count = themeItems.filter(reviewed).length;
  element("#progress").textContent =
    count +
    " / " +
    themeItems.length +
    " " +
    state.theme +
    " reviewed · " +
    visible.length +
    " shown";
  const meter = element<HTMLProgressElement>("#meter");
  meter.max = themeItems.length;
  meter.value = count;
  const paired = themeItems.filter((item) => !gap(item)).length;
  element("#coverage").textContent = paired + " pairs · " + (themeItems.length - paired) + " gaps";
  element("#counts").textContent =
    themeItems.filter(differs).length +
    " different · " +
    themeItems.filter(stale).length +
    " to re-review · " +
    themeItems.filter((item) => item.candidate).length +
    " candidate images";
  // Editing can remove the active item from a filter while the note still has focus.
  const index = items.findIndex((item) => item.id === state.id);
  const previousItem = items.slice(0, index).reverse().find(matches);
  const nextItem = items.slice(index + 1).find(matches);
  const prev = element<HTMLButtonElement>("#prev");
  const next = element<HTMLButtonElement>("#next");
  prev.disabled = !previousItem;
  next.disabled = !nextItem;
  prev.onclick = () => previousItem && select(previousItem.id);
  next.onclick = () => nextItem && select(nextItem.id);
}

function draw(item: Item, source: Source | "candidate") {
  const figure = document.createElement("figure"),
    caption = document.createElement("figcaption");

  caption.textContent =
    source === "candidate"
      ? "After"
      : source === "main"
        ? "Original"
        : source === "previous"
          ? "Previous"
          : "Pre-polish";
  const revision = document.createElement("code");
  revision.textContent = revisions[source].slice(0, 9);
  caption.append(revision);
  caption.title = revisions[source];
  figure.append(caption);
  const hash = item[source];

  if (hash) {
    const img = new Image();
    img.alt = item.title + " · " + caption.textContent;
    img.src = "data:image/png;base64," + images[hash];
    img.onclick = zoom;
    figure.append(img);
  } else {
    const missing = document.createElement("p");
    missing.textContent =
      source === "main" && item.group === "Introduction"
        ? "Added in redesign"
        : "No capture on this revision";
    figure.append(missing);
  }

  stage.append(figure);
}

function render() {
  list();
  const item = items.find((row) => row.id === state.id);
  stage.replaceChildren();
  note.disabled = approve.disabled = !item;
  note.value = item ? (entries.get(item.id)?.text ?? "") : "";
  showDecision(item);
  element("#title").textContent = item?.title ?? "No matching states";
  element("#key").textContent = item
    ? item.id +
      " · " +
      (stale(item)
        ? "Capture changed · re-review"
        : gap(item)
          ? "Unpaired"
          : differs(item)
            ? "Changed"
            : "Identical")
    : "";
  stage.classList.toggle("zoom", state.zoom);
  setIcon(element("#zoom"), state.zoom ? "zoom-out" : "zoom-in");
  element("#zoom").setAttribute("aria-label", state.zoom ? "Fit" : "Zoom");

  if (item) {
    if (state.view !== "after") draw(item, state.before);

    if (state.view !== "before") draw(item, "candidate");
  }

  history.replaceState(null, "", "#" + state.id);
  store("settings", state);
  const { top, left } = state;
  requestAnimationFrame(() => stage.scrollTo(left, top));
}

function select(id: string) {
  state.id = id;
  state.top = state.left = 0;
  render();
  nav.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest" });
}

function apply() {
  const first = items.find(matches);

  if (!items.some((item) => item.id === state.id && matches(item))) select(first?.id ?? "");
  else render();
}

function edit(toggle = false) {
  const item = items.find((row) => row.id === state.id);

  if (!item) return;
  const old = entries.get(item.id);

  const entry: Note = {
    version: newVersion(),
    parent: old?.pending ? old.parent : (old?.version ?? ""),
    pending: true,
    text: note.value,
    done: toggle ? !approved(item) : approved(item),
    before: state.before,
    original: revisions[state.before],
    candidate: revisions.candidate,
    image: item.candidate,
    reference: item[state.before],
  };

  if (!entry.parent && !entry.done && !entry.text.trim() && !sending) {
    entries.delete(item.id);

    try {
      localStorage.removeItem(prefix + "note/" + item.id);
    } catch {
      persistent = false;
    }
  } else {
    entries.set(item.id, entry);
    store("note/" + item.id, entry);
  }

  updateDrafts();
  list();
  showDecision(item);
  element("#key").textContent = item.id + " · " + decision(item);
}

function zoom() {
  state.zoom = !state.zoom;
  state.top = state.left = 0;
  render();
}

function deepLink() {
  const item = items.find((row) => row.id === location.hash.slice(1));

  if (item && item.id !== state.id) {
    state.id = item.id;
    state.theme = item.mode;
    state.top = state.left = state.list = 0;

    if (!matches(item)) {
      state.search = "";
      state.filter = "all";
      state.changed = false;
    }
  }

  search.value = state.search;
  changed.checked = state.changed;

  for (const key of ["theme", "filter", "before", "view"] as const) {
    const input = element<HTMLSelectElement>("#" + key);
    input.value = state[key];
    input.onchange = () => {
      if (key === "before")
        state.before =
          input.value === "previous" ? "previous" : input.value === "main" ? "main" : "base";
      else state[key] = input.value;

      if (key === "theme") state.id = state.id.replace(/^[^/]+/, state.theme);
      apply();
    };
  }

  render();
  nav.scrollTop = state.list;
}

search.oninput = () => {
  state.search = search.value;
  apply();
};

changed.onchange = () => {
  state.changed = changed.checked;
  apply();
};

note.oninput = () => edit();

approve.onclick = () => edit(true);

element("#zoom").onclick = zoom;

stage.onscroll = () => {
  state.top = stage.scrollTop;
  state.left = stage.scrollLeft;
  store("settings", state);
};

nav.onscroll = () => {
  state.list = nav.scrollTop;
  store("settings", state);
};

function newVersion() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16)).join("-");
}

const send = element<HTMLButtonElement>("#send");
let sending = false;

function syncStatus(name: string, message: string) {
  setIcon(element("#sync-icon"), name);
  save.textContent = message;
}

function drafts() {
  return [...entries].filter(([, entry]) => entry.pending);
}

function updateDrafts() {
  const count = drafts().length;
  send.disabled = sending || !count;
  element("#unsent").textContent = count ? "(" + count + ")" : "";

  if (!count && !sending) syncStatus("cloud-check", "No unsent feedback");

  if (count)
    syncStatus(
      "cloud-upload",
      persistent ? "Drafts saved in this browser" : "Keep this tab open to send",
    );
}

async function resolveConflict(remote: Note & { id: string }) {
  const local = entries.get(remote.id);

  if (!local?.pending) return;
  const dialog = element<HTMLDialogElement>("#conflict");

  const summary = (entry: Note) =>
    [entry.done ? "Approved" : "", entry.text].filter(Boolean).join("\n") || "Unreviewed";

  element("#conflict-id").textContent = remote.id;
  element("#saved-note").textContent = summary(remote);
  element("#draft-note").textContent = summary(local);
  dialog.returnValue = "";
  dialog.showModal();
  await new Promise<void>((resolve) =>
    dialog.addEventListener("close", () => resolve(), { once: true }),
  );

  if (dialog.returnValue === "draft") {
    local.parent = remote.version;
    store("note/" + remote.id, local);
  } else if (dialog.returnValue === "saved") {
    const saved = { ...remote, pending: false };
    entries.set(remote.id, saved);
    store("note/" + remote.id, saved);
    apply();
  } else {
    syncStatus("cloud-off", "Conflict unresolved · nothing sent");

    return;
  }

  updateDrafts();
  syncStatus("cloud-check", drafts().length ? "Resolved · send remaining drafts" : "Up to date");
}

async function submit() {
  const batch = drafts();

  if (sending || !batch.length) return;
  sending = true;
  send.disabled = true;

  try {
    const response = await fetch("feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(batch.map(([id, { pending, ...entry }]) => ({ id, ...entry }))),
      signal: AbortSignal.timeout(10000),
    });

    if (response.status === 409) {
      await resolveConflict(await response.json());

      return;
    }

    if (!response.ok) throw new Error("Send failed");

    for (const [id, entry] of batch) {
      const current = entries.get(id)!;

      if (current.version === entry.version) current.pending = false;
      else current.parent = entry.version;
      store("note/" + id, current);
    }

    syncStatus("cloud-check", "Feedback sent · " + batch.length + " saved");
  } catch {
    syncStatus(
      "cloud-off",
      persistent ? "Not sent · drafts saved, retry" : "Not sent · keep this tab open",
    );
  } finally {
    sending = false;
    send.disabled = !drafts().length;

    if (send.disabled) element("#unsent").textContent = "";
  }
}

async function start() {
  if (revisions.previous)
    element<HTMLSelectElement>("#before").add(new Option("Previous review", "previous"));
  else if (state.before === "previous") state.before = "main";

  try {
    const response = await fetch("feedback", { signal: AbortSignal.timeout(6000) });

    if (!response.ok) throw new Error("Unavailable");
    const saved: Array<Note & { id: string }> = await response.json();

    for (const entry of saved) {
      if (entries.get(entry.id)?.pending) continue;
      const local = { ...entry, pending: false };
      entries.set(entry.id, local);
      store("note/" + entry.id, local);
    }

    syncStatus("cloud-check", "All feedback up to date");
  } catch {
    syncStatus("cloud-off", "Offline · using local drafts");
  }

  deepLink();

  if (drafts().length) updateDrafts();
  else send.disabled = true;
}

send.onclick = () => void submit();

window.onhashchange = deepLink;

void start();
