type Source = "main" | "base";

interface Item {
  id: string;
  group: string;
  title: string;
  mode: string;
  main: string | null;
  base: string | null;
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
  done = element<HTMLInputElement>("#done"),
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

function stale(item: Item) {
  const entry = entries.get(item.id);

  return entry && (entry.image !== item.candidate || entry.reference !== item[entry.before]);
}

function reviewed(item: Item) {
  return entries.get(item.id)?.done && !stale(item);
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
    else if (reviewed(item)) status.append(icon("circle-check"));

    if (entries.get(item.id)?.text) status.append(icon("message-square"));

    if (gap(item)) status.append(icon("circle-dashed"));
    else if (differs(item)) {
      const dot = document.createElement("i");
      dot.className = "dot";
      status.append(dot);
    }

    status.setAttribute(
      "aria-label",
      [
        stale(item) ? "Re-review" : reviewed(item) ? "Reviewed" : "",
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
  const count = items.filter(reviewed).length;
  element("#progress").textContent =
    count + " / " + items.length + " reviewed · " + visible.length + " shown";
  const meter = element<HTMLProgressElement>("#meter");
  meter.max = items.length;
  meter.value = count;
  const paired = items.filter((item) => !gap(item)).length;
  element("#coverage").textContent = paired + " pairs · " + (items.length - paired) + " gaps";
  element("#counts").textContent =
    items.filter(differs).length +
    " different · " +
    items.filter(stale).length +
    " to re-review · " +
    items.filter((item) => item.candidate).length +
    " candidate images";
  const index = visible.findIndex((item) => item.id === state.id);
  element<HTMLButtonElement>("#prev").disabled = index <= 0;
  element<HTMLButtonElement>("#next").disabled = index >= visible.length - 1;
}

function draw(item: Item, source: Source | "candidate") {
  const figure = document.createElement("figure"),
    caption = document.createElement("figcaption");

  caption.textContent =
    source === "candidate" ? "After" : source === "main" ? "Original" : "Pre-polish";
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
  note.disabled = done.disabled = !item;
  note.value = item ? (entries.get(item.id)?.text ?? "") : "";
  done.checked = Boolean(item && reviewed(item));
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

function edit() {
  const item = items.find((row) => row.id === state.id);

  if (!item) return;
  const old = entries.get(item.id);

  const entry: Note = {
    version: newVersion(),
    parent: old?.pending ? old.parent : (old?.version ?? ""),
    pending: true,
    text: note.value,
    done: done.checked,
    before: state.before,
    original: revisions[state.before],
    candidate: revisions.candidate,
    image: item.candidate,
    reference: item[state.before],
  };

  if (old && stale(item) && !done.checked)
    Object.assign(entry, {
      image: old.image,
      reference: old.reference,
      original: old.original,
      candidate: old.candidate,
      before: old.before,
    });
  entries.set(item.id, entry);
  store("note/" + item.id, entry);
  queue();
  list();

  if (done.checked) element("#key").textContent = item.id + " · Reviewed";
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
      if (key === "before") state.before = input.value === "main" ? "main" : "base";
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

note.oninput = edit;

done.onchange = edit;

element("#zoom").onclick = zoom;

element("#prev").onclick = () =>
  select(visible[visible.findIndex((i) => i.id === state.id) - 1].id);

element("#next").onclick = () =>
  select(visible[visible.findIndex((i) => i.id === state.id) + 1].id);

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
let timer = 0;
let sending = false;

function syncStatus(name: string, message: string) {
  setIcon(element("#sync-icon"), name);
  save.textContent = message;
}

function queue() {
  syncStatus("cloud-upload", persistent ? "Draft saved · syncing…" : "Saving…");
  clearTimeout(timer);
  timer = window.setTimeout(sync, 750);
}

async function sync() {
  if (location.protocol === "file:") {
    syncStatus("cloud-off", "Draft saved · open the review server to send");

    return;
  }

  if (sending) return;
  sending = true;
  send.disabled = true;
  clearTimeout(timer);

  try {
    if (!Array.from(entries.values()).some((entry) => entry.pending)) {
      const response = await fetch("feedback", { signal: AbortSignal.timeout(6000) });

      if (!response.ok) throw new Error("Unavailable");
    }

    for (const [id, entry] of entries) {
      if (!entry.pending) continue;
      const { pending, ...payload } = entry;

      const response = await fetch("feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...payload }),
        signal: AbortSignal.timeout(8000),
      });

      if (response.status === 409) {
        const remote = await response.json();

        if (
          !confirm(
            "This screen has newer feedback in the review file. Replace it with this draft? The earlier note stays in the file history.\n\n" +
              remote.text,
          )
        ) {
          syncStatus("cloud-off", "Conflict · draft kept locally");

          return;
        }

        entry.parent = remote.version;
        store("note/" + id, entry);
        queue();

        return;
      }

      if (!response.ok) throw new Error("Save failed");
      const latest = entries.get(id)!;

      if (latest.version === entry.version) latest.pending = false;
      else latest.parent = entry.version;
      store("note/" + id, latest);
    }

    if (Array.from(entries.values()).some((entry) => entry.pending)) queue();
    else syncStatus("cloud-check", "Synced to feedback file");
  } catch {
    syncStatus(
      "cloud-off",
      persistent ? "Offline · drafts saved here" : "Offline · keep this tab open",
    );
    timer = window.setTimeout(sync, 5000);
  } finally {
    sending = false;
    send.disabled = false;
  }
}

async function start() {
  try {
    const response = await fetch("feedback", { signal: AbortSignal.timeout(6000) });

    if (!response.ok) throw new Error("Unavailable");
    const saved: Array<Note & { id: string; savedAt: string }> = await response.json();

    for (const entry of saved) {
      if (entries.get(entry.id)?.pending) continue;
      const { id, savedAt, ...fields } = entry;
      const local = { ...fields, pending: false };
      entries.set(entry.id, local);
      store("note/" + entry.id, local);
    }

    syncStatus("cloud-check", "Synced to feedback file");
  } catch {
    syncStatus("cloud-off", "Offline · using local drafts");
  }

  deepLink();

  if (Array.from(entries.values()).some((entry) => entry.pending)) void sync();
}

send.onclick = () => void sync();

window.ononline = () => void sync();

window.onhashchange = deepLink;

void start();
