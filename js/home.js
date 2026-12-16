import { supabase, call } from "./api.js";

const $ = (id) => document.getElementById(id);
const inviteToken = new URLSearchParams(location.search).get("invite");

function showMessage(text) {
  const box = $("message");
  box.textContent = text;
  box.classList.toggle("hidden", !text);
  if (text) box.scrollIntoView({ behavior: "smooth", block: "center" });
}

// Turns technical errors into friendly messages
function friendlyError(error) {
  const raw = String(error?.message || error || "");
  const text = raw.toLowerCase();
  const code = error?.code || "";

  if (raw === "NOT_CONFIGURED")
    return "The game isn't set up yet: add your Supabase URL and key in js/config.js.";
  if (/anonymous.*disabled/.test(text))
    return "Anonymous sign-ins are turned off in Supabase. Turn them on and try again.";
  if (error?.status === 429 || /rate limit|too many requests/.test(text))
    return "Too many tries right now. Please wait a while and try again.";
  if (/failed to fetch|network|load failed/.test(text))
    return "Can't reach the server. Check your internet and try again.";
  if (["PGRST202", "42883", "42P01"].includes(code))
    return "The database isn't fully set up: " + raw;
  if (/api key/.test(text))
    return "The Supabase key in js/config.js looks wrong.";
  if (/password/.test(text))
    return "Wrong password. Check the password and room code, then try again.";
  if (/\bfull\b|max(imum)? (number of )?players|20 players/.test(text))
    return "That room is full (20 players max).";
  if (/nickname.*(taken|in use|exists)|(taken|duplicate).*nickname/.test(text))
    return "Someone in that room already has this nickname. Pick another one.";
  if (/kicked|banned/.test(text)) return "You were removed from that room.";
  if (
    /not found|no such|not exist|no longer|closed|expired|deleted|no room|invalid (invite|token|code|link|room)/.test(
      text,
    )
  )
    return "That room doesn't exist anymore. Check the code, or ask the host for a new invite.";

  return "Something went wrong: " + raw;
}

// Shared by all three forms
function handleForm(formId, action) {
  const form = $(formId);
  const button = form.querySelector("button[type=submit]");
  const label = button.textContent;

  const reset = () => {
    button.disabled = false;
    button.textContent = label;
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;

    const values = Object.fromEntries(new FormData(form));
    const nickname = values.nickname.trim();
    if (!nickname) return showMessage("Please type a nickname.");

    showMessage("");
    button.disabled = true;
    button.textContent = "Please wait…";

    try {
      const roomId = await action({ ...values, nickname });
      if (!roomId) throw new Error("Room not found");
      location.href = `room.html?id=${encodeURIComponent(roomId)}`;
    } catch (error) {
      console.error(error);
      showMessage(friendlyError(error));
      reset();
    }
  });

  // Fixes a stuck button after using the phone's Back button
  window.addEventListener("pageshow", reset);
}

handleForm("create-form", async ({ nickname, password }) => {
  const room = await call("create_room", {
    p_nickname: nickname,
    p_password: password,
  });
  return room?.room_id;
});

handleForm("join-form", ({ code, password, nickname }) =>
  call("join_room_with_password", {
    p_code: code.trim().toUpperCase(),
    p_password: password,
    p_nickname: nickname,
  }),
);

handleForm("invite-form", ({ nickname }) =>
  call("join_room_with_token", { p_token: inviteToken, p_nickname: nickname }),
);

function showTab(name) {
  for (const tab of ["create", "join"]) {
    $(`tab-${tab}`).classList.toggle("active", tab === name);
    $(`${tab}-form`).classList.toggle("hidden", tab !== name);
  }
  showMessage("");
}

$("tab-create").addEventListener("click", () => showTab("create"));
$("tab-join").addEventListener("click", () => showTab("join"));
$("game-imposter").addEventListener("click", () =>
  $("forms").scrollIntoView({ behavior: "smooth" }),
);

// Show the right view
$("loading").classList.add("hidden");
if (inviteToken) {
  $("invite").classList.remove("hidden");
} else {
  $("picker").classList.remove("hidden");
  $("forms").classList.remove("hidden");
}
if (!supabase) showMessage(friendlyError(new Error("NOT_CONFIGURED")));
