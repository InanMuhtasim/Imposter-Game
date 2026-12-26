import { init, call, getState, subscribe } from "./api.js";
import { renderChat } from "./chat.js";

const SCREENS = {
  lobby: "lobby",
  answering: "answer",
  reveal: "reveal",
  voting: "vote",
  vote_done: "vote",
  results: "results",
};

const roomId = new URLSearchParams(location.search).get("id");
const screenEl = document.getElementById("screen");
const chatEl = document.getElementById("chat");
const toastEl = document.getElementById("toast");

let stopped = false;
let refreshing = false;
let refreshAgain = false;
let currentScreen = "";
let timer = null;
let unsubscribe = null;
let toastTimer = null;

function toast(message) {
  toastEl.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.textContent = ""), 3500);
}

function isNetworkError(error) {
  return /failed to fetch|network|load failed/i.test(error?.message || "");
}

// True when the room is gone or this player is no longer in it
function isGone(error) {
  const code = error?.code || "";
  if (isNetworkError(error) || ["PGRST202", "42883", "42P01"].includes(code))
    return false;
  if (["P0001", "P0002", "22P02"].includes(code)) return true;
  return /not (a )?member|not in (this |the )?room|kicked|removed|room not found|no longer|closed/i.test(
    error?.message || "",
  );
}

function errorText(error) {
  if (isNetworkError(error)) return "Connection problem. Check your internet.";
  return error?.message || "Something went wrong.";
}

function showNotice(text) {
  const card = document.createElement("div");
  card.className = "card center pop";
  card.textContent = text;
  screenEl.replaceChildren(card);
  currentScreen = "";
}

function stop() {
  stopped = true;
  clearInterval(timer);
  if (unsubscribe) unsubscribe();
}

function goHome(message) {
  if (stopped) return;
  stop();
  chatEl.replaceChildren();
  if (message) showNotice(message);
  setTimeout(() => location.replace("index.html"), message ? 2500 : 0);
}

// Passed to every screen
const actions = {
  toast,
  async call(fnName, params = {}) {
    let data;
    try {
      data = await call(fnName, params);
    } catch (error) {
      console.error(error);
      toast(errorText(error));
      throw error;
    }
    if (fnName === "close_room" || fnName === "leave_room") goHome();
    else await refresh();
    return data;
  },
};

async function show(state) {
  const name = SCREENS[state.room.phase];
  const key = `${name}-${state.round?.number ?? 0}`;

  let screen = null;
  try {
    screen = await import(`./screens/${name}.js`);
  } catch (error) {
    console.warn(`Could not load screen "${name}"`, error);
  }
  if (stopped) return;

  if (currentScreen !== key) {
    screenEl.replaceChildren();
    currentScreen = key;
  }

  if (!screen?.render) {
    const card = document.createElement("div");
    card.className = "card center";
    card.textContent = `This screen is not built yet (phase: ${state.room.phase}).`;
    screenEl.replaceChildren(card);
  } else {
    try {
      screen.render(screenEl, state, actions);
    } catch (error) {
      console.error(error);
      toast("This screen hit an error.");
    }
  }

  renderInvite(state);
  renderChat(chatEl, state, actions);
}

async function refresh() {
  if (stopped) return;
  if (refreshing) {
    refreshAgain = true;
    return;
  }
  refreshing = true;
  try {
    do {
      refreshAgain = false;
      const state = await getState(roomId);
      if (stopped) return;
      if (!state?.room || !state?.me) {
        goHome("You are no longer in this room.");
        return;
      }
      await show(state);
    } while (refreshAgain && !stopped);
  } catch (error) {
    console.error(error);
    if (isGone(error))
      goHome("This room is closed, or you were removed from it.");
    else toast(errorText(error));
  } finally {
    refreshing = false;
  }
}

async function beat() {
  if (stopped) return;
  try {
    await call("heartbeat", { p_room_id: roomId });
  } catch (error) {
    console.error(error); // refresh() below decides whether we were removed
  }
  await refresh();
}

async function start() {
  if (!roomId) return location.replace("index.html");

  try {
    import { init, call, getState, subscribe } from "./api.js";
    import { renderChat } from "./chat.js";

    const SCREENS = {
      lobby: "lobby",
      answering: "answer",
      reveal: "reveal",
      voting: "vote",
      vote_done: "vote",
      results: "results",
    };

    const roomId = new URLSearchParams(location.search).get("id");
    const screenEl = document.getElementById("screen");
    const chatEl = document.getElementById("chat");
    const toastEl = document.getElementById("toast");

    let stopped = false;
    let refreshing = false;
    let refreshAgain = false;
    let currentScreen = "";
    let timer = null;
    let backupTimer = null;
    let unsubscribe = null;
    let toastTimer = null;

    function toast(message) {
      toastEl.textContent = message;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => (toastEl.textContent = ""), 3500);
    }

    function isNetworkError(error) {
      return /failed to fetch|network|load failed/i.test(error?.message || "");
    }

    // True when the room is gone or this player is no longer in it
    function isGone(error) {
      const code = error?.code || "";
      if (
        isNetworkError(error) ||
        ["PGRST202", "42883", "42P01"].includes(code)
      )
        return false;
      if (["P0001", "P0002", "22P02"].includes(code)) return true;
      return /not (a )?member|not in (this |the )?room|kicked|removed|room not found|no longer|closed/i.test(
        error?.message || "",
      );
    }

    function errorText(error) {
      if (isNetworkError(error))
        return "Connection problem. Check your internet.";
      return error?.message || "Something went wrong.";
    }

    function showNotice(text) {
      const card = document.createElement("div");
      card.className = "card center pop";
      card.textContent = text;
      screenEl.replaceChildren(card);
      currentScreen = "";
    }

    function stop() {
      stopped = true;
      clearInterval(timer);
      clearInterval(backupTimer);
      if (unsubscribe) unsubscribe();
    }

    function goHome(message) {
      if (stopped) return;
      stop();
      chatEl.replaceChildren();
      if (message) showNotice(message);
      setTimeout(() => location.replace("index.html"), message ? 2500 : 0);
    }

    // Passed to every screen
    const actions = {
      toast,
      async call(fnName, params = {}) {
        let data;
        try {
          data = await call(fnName, params);
        } catch (error) {
          console.error(error);
          toast(errorText(error));
          throw error;
        }
        if (fnName === "close_room" || fnName === "leave_room") goHome();
        else await refresh();
        return data;
      },
    };

    async function show(state) {
      const name = SCREENS[state.room.phase];
      const key = `${name}-${state.round?.number ?? 0}`;

      let screen = null;
      try {
        screen = await import(`./screens/${name}.js`);
      } catch (error) {
        console.warn(`Could not load screen "${name}"`, error);
      }
      if (stopped) return;

      if (currentScreen !== key) {
        screenEl.replaceChildren();
        currentScreen = key;
      }

      if (!screen?.render) {
        const card = document.createElement("div");
        card.className = "card center";
        card.textContent = `This screen is not built yet (phase: ${state.room.phase}).`;
        screenEl.replaceChildren(card);
      } else {
        try {
          screen.render(screenEl, state, actions);
        } catch (error) {
          console.error(error);
          toast("This screen hit an error.");
        }
      }

      renderChat(chatEl, state, actions);
    }

    async function refresh() {
      if (stopped) return;
      if (refreshing) {
        refreshAgain = true;
        return;
      }
      refreshing = true;
      try {
        do {
          refreshAgain = false;
          const state = await getState(roomId);
          if (stopped) return;
          if (!state?.room || !state?.me) {
            goHome("You are no longer in this room.");
            return;
          }
          await show(state);
        } while (refreshAgain && !stopped);
      } catch (error) {
        console.error(error);
        if (isGone(error))
          goHome("This room is closed, or you were removed from it.");
        else toast(errorText(error));
      } finally {
        refreshing = false;
      }
    }

    async function beat() {
      if (stopped) return;
      try {
        await call("heartbeat", { p_room_id: roomId });
      } catch (error) {
        console.error(error); // refresh() below decides whether we were removed
      }
      await refresh();
    }

    async function start() {
      if (!roomId) return location.replace("index.html");

      try {
        await init();
      } catch (error) {
        console.error(error);
        showNotice(
          error.message === "NOT_CONFIGURED"
            ? "The game isn't set up yet: check js/config.js."
            : "Can't connect. Check your internet and refresh the page.",
        );
        return;
      }

      unsubscribe = subscribe(roomId, refresh);
      timer = setInterval(beat, 15000);
      backupTimer = setInterval(() => {
        if (document.visibilityState === "visible") refresh();
      }, 5000);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") beat();
      });
      await beat();
    }

    start();
  } catch (error) {
    console.error(error);
    showNotice(
      error.message === "NOT_CONFIGURED"
        ? "The game isn't set up yet: check js/config.js."
        : "Can't connect. Check your internet and refresh the page.",
    );
    return;
  }

  unsubscribe = subscribe(roomId, refresh);
  timer = setInterval(beat, 15000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") beat();
  });
  await beat();
}

start();
