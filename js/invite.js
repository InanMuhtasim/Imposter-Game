const openButton = document.getElementById("invite-button");

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const COPY_TEXT = "🔗 Copy invite link";
let copyTimer = null;

const dialog = el("dialog", "card invite-dialog");
const box = el("div", "stack center");
const code = el("div", "room-code");

const linkInput = el("input", "input");
linkInput.readOnly = true;
linkInput.setAttribute("aria-label", "Invite link");

const copy = el("button", "btn btn-primary btn-block", COPY_TEXT);
copy.type = "button";

const close = el("button", "btn btn-block", "Close");
close.type = "button";

box.append(
  el("h2", "", "Invite friends"),
  el("p", "muted", "Room code"),
  code,
  linkInput,
  copy,
  close,
);
dialog.append(box);
document.body.append(dialog);

openButton?.addEventListener("click", () => dialog.showModal());
close.addEventListener("click", () => dialog.close());

copy.addEventListener("click", async () => {
  clearTimeout(copyTimer);
  try {
    await navigator.clipboard.writeText(linkInput.value);
    copy.textContent = "Copied!";
  } catch {
    linkInput.select();
    copy.textContent = "Copy the selected link above";
  }
  copyTimer = setTimeout(() => (copy.textContent = COPY_TEXT), 2000);
});

export function renderInvite(state) {
  const token = state.room.invite_token;
  const link = token
    ? new URL(`index.html?invite=${encodeURIComponent(token)}`, location.href)
        .href
    : "";

  code.textContent = state.room.code;
  if (linkInput.value !== link) linkInput.value = link;
  linkInput.classList.toggle("hidden", !link);
  copy.classList.toggle("hidden", !link);
  openButton?.classList.remove("hidden");
}
