let view = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function build(container) {
  const v = {
    open: false,
    seen: new Set(),
    firstLoad: true,
    signature: null,
    messages: [],
  };

  v.root = el("div");

  const header = el("button", "btn btn-block");
  header.type = "button";
  header.setAttribute("aria-expanded", "false");
  const label = el("span", "", "💬 Chat ▾");
  v.badge = el("span", "badge badge-imposter hidden");
  header.append(label, v.badge);

  v.body = el("div", "hidden");
  v.list = el("ul", "chat-messages");
  const form = el("form", "chat-form");
  const input = el("input", "input");
  input.maxLength = 300;
  input.placeholder = "Say something…";
  input.autocomplete = "off";
  input.setAttribute("aria-label", "Message");
  const send = el("button", "btn btn-primary", "Send");
  send.type = "submit";
  form.append(input, send);
  v.body.append(v.list, form);
  v.root.append(header, v.body);
  container.replaceChildren(v.root);

  header.addEventListener("click", () => {
    v.open = !v.open;
    v.body.classList.toggle("hidden", !v.open);
    header.setAttribute("aria-expanded", String(v.open));
    label.textContent = v.open ? "💬 Chat ▴" : "💬 Chat ▾";
    if (v.open) {
      markRead(v);
      v.list.scrollTop = v.list.scrollHeight;
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || send.disabled) return;
    send.disabled = true;
    try {
      await v.actions.call("send_message", {
        p_room_id: v.roomId,
        p_text: text,
      });
      if (input.value.trim() === text) input.value = "";
    } catch {
      // the error toast is already shown; keep the typed text
    } finally {
      send.disabled = false;
    }
  });

  return v;
}

function markRead(v) {
  v.messages.forEach((m) => v.seen.add(m.id));
  v.badge.classList.add("hidden");
}

export function renderChat(container, state, actions) {
  if (!view || view.root.parentNode !== container) view = build(container);
  const v = view;
  v.actions = actions;
  v.roomId = state.room.id;
  v.messages = [...(state.messages || [])].sort(
    (a, b) => new Date(a.created_at) - new Date(b.created_at),
  );

  const signature = v.messages.map((m) => m.id).join(",");
  if (signature !== v.signature) {
    v.signature = signature;
    const nearBottom =
      v.list.scrollHeight - v.list.scrollTop - v.list.clientHeight < 60;

    v.list.replaceChildren(
      ...v.messages.map((m) => {
        const mine = m.nickname === state.me.nickname;
        const item = el("li", mine ? "chat-message mine" : "chat-message");
        item.append(
          el("span", "chat-name", m.nickname),
          el("span", "", m.text),
        );
        return item;
      }),
    );
    if (nearBottom) v.list.scrollTop = v.list.scrollHeight;
  }

  if (v.open || v.firstLoad) {
    v.firstLoad = false;
    markRead(v);
    return;
  }

  const unread = v.messages.filter(
    (m) => !v.seen.has(m.id) && m.nickname !== state.me.nickname,
  ).length;
  v.badge.textContent = String(unread);
  v.badge.classList.toggle("hidden", unread === 0);
}
