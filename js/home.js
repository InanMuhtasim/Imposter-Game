import { supabase, call, getState } from "./api.js";

const $ = (id) => document.getElementById(id);
const inviteToken = new URLSearchParams(location.search).get("invite");

const NAME_KEY = "imposter.nickname";
const ROOMS_KEY = "imposter.rooms"; // invite token -> room id

/* ---------- Saved on this phone ---------- */

// Storage can be blocked (private mode), so never let it break the page
function load(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // not saved; the player will just be asked again
  }
}

function savedRooms() {
  try {
    return JSON.parse(load(ROOMS_KEY)) || {};
  } catch {
    return {};
  }
}

function rememberRoom(token, roomId) {
  const rooms = Object.entries(savedRooms()).filter(([key]) => key !== token);
  rooms.push([token, roomId]);
  save(ROOMS_KEY, JSON.stringify(Object.fromEntries(rooms.slice(-20))));
}

const roomUrl = (roomId) => `room.html?id=${encodeURIComponent(roomId)}`;

/* ---------- Messages ---------- */

function showMessage(text, box = $("message")) {
  box.textContent = text;
  box.classList.toggle("hidden", !text);
  if (text) box.scrollIntoView({ behavior: "smooth", block: "nearest" });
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

// The login saved on this phone no longer works
function isSessionError(error) {
  return /not signed in|jwt|refresh token|session (missing|not found|expired)/i.test(
    error?.message || "",
  );
}

async function forgetSession() {
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch (error) {
    console.error(error);
  }
}

/* ---------- Forms ---------- */

// Remember the nickname and the room, then go in
async function enterRoom(roomId, nickname, token) {
  save(NAME_KEY, nickname);
  try {
    const state = await getState(roomId);
    token = state?.room?.invite_token || token;
  } catch (error) {
    console.error(error); // the room page will sort it out
  }
  if (token) rememberRoom(token, roomId);
  location.href = roomUrl(roomId);
}

// Shared by all three forms
function handleForm(formId, action) {
  const form = $(formId);
  const button = form.querySelector("button[type=submit]");
  const box = form.querySelector(".notice");
  let label = "";

  const reset = () => {
    if (!button.disabled) return;
    button.disabled = false;
    button.textContent = label;
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;

    const values = Object.fromEntries(new FormData(form));
    const nickname = values.nickname.trim();
    if (!nickname) return showMessage("Please type a nickname.", box);

    showMessage("", box);
    label = button.textContent;
    button.disabled = true;
    button.textContent = "Please wait…";

    try {
      const roomId = await action({ ...values, nickname });
      if (!roomId) throw new Error("Room not found");
      await enterRoom(
        roomId,
        nickname,
        formId === "invite-form" ? inviteToken : null,
      );
    } catch (error) {
      console.error(error);
      if (isSessionError(error)) {
        await forgetSession();
        location.reload();
        return;
      }
      showMessage(friendlyError(error), box);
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

/* ---------- Pop-ups ---------- */

function openModal(name) {
  const modal = $(`${name}-modal`);
  const form = $(`${name}-form`);
  showMessage("", form.querySelector(".notice"));

  const nickname = form.querySelector("[name=nickname]");
  if (!nickname.value) nickname.value = load(NAME_KEY) || "";

  modal.showModal(); // the Escape key closes it automatically
}

for (const modal of document.querySelectorAll(".modal")) {
  modal
    .querySelector(".modal-close")
    .addEventListener("click", () => modal.close());

  // Tap outside: the press must start and end on the dark background
  let pressedOutside = false;
  modal.addEventListener("pointerdown", (event) => {
    pressedOutside = event.target === modal;
  });
  modal.addEventListener("click", (event) => {
    if (pressedOutside && event.target === modal) modal.close();
  });
}

$("open-create").addEventListener("click", () => openModal("create"));
$("open-join").addEventListener("click", () => openModal("join"));
$("game-imposter").addEventListener("click", () => openModal("create"));

/* ---------- Invite link ---------- */

async function isStillPlayer(roomId) {
  try {
    const state = await getState(roomId);
    return Boolean(state?.players?.some((p) => p.id === state.me?.id));
  } catch (error) {
    console.error(error);
    return false;
  }
}

async function showInvite() {
  let session = null;
  if (supabase) {
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      session = data.session;
    } catch (error) {
      console.error(error);
      await forgetSession();
    }
  }

  // Already a player in this room: go straight in
  const roomId = savedRooms()[inviteToken];
  if (session && roomId && (await isStillPlayer(roomId))) {
    location.replace(roomUrl(roomId));
    return;
  }

  const form = $("invite-form");
  const input = form.querySelector("[name=nickname]");
  const name = load(NAME_KEY) || "";
  input.value = name;

  // With no saved login we ask for the nickname again
  if (session && name) {
    const button = form.querySelector("button[type=submit]");
    $("invite-name").classList.add("hidden");
    button.textContent = `Join as ${name}`;
    $("change-name").classList.remove("hidden");

    $("change-name").addEventListener("click", () => {
      $("invite-name").classList.remove("hidden");
      $("change-name").classList.add("hidden");
      button.textContent = "Join game";
      input.select();
    });
  }

  $("loading").classList.add("hidden");
  $("invite").classList.remove("hidden");
}

/* ---------- Show the right view ---------- */

if (inviteToken) {
  showInvite();
} else {
  $("loading").classList.add("hidden");
  $("picker").classList.remove("hidden");
  $("forms").classList.remove("hidden");
}
if (!supabase) showMessage(friendlyError(new Error("NOT_CONFIGURED")));
