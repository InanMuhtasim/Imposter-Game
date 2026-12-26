let view = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick) {
  const node = el("button", className, text);
  node.type = "button";
  if (onClick) node.addEventListener("click", onClick);
  return node;
}

function radio(name, value, text, checked) {
  const label = el("label", "check");
  const input = el("input");
  input.type = "radio";
  input.name = name;
  input.value = value;
  input.checked = checked;
  label.append(input, el("span", "", text));
  return { label, input };
}

function field(text, control) {
  const label = el("label", "", text);
  label.append(control);
  return label;
}

/* ---------- Player list (host and players) ---------- */

function playerList() {
  const card = el("div", "card stack");
  const heading = el("h3");
  const list = el("ul", "list");
  card.append(heading, list);
  let signature = "";

  function update(state, actions) {
    const next = JSON.stringify([
      state.me.id,
      state.me.is_host,
      state.players.map((p) => [
        p.id,
        p.nickname,
        p.is_host,
        p.status,
        p.online,
        p.score,
      ]),
    ]);
    if (next === signature) return;
    signature = next;

    heading.textContent = `Players (${state.players.length}/20)`;
    list.replaceChildren(
      ...state.players.map((p) => {
        const item = el("li");
        item.append(
          el(
            "span",
            `player-name ${p.online ? "online" : "offline"}`,
            p.nickname,
          ),
        );
        if (p.id === state.me.id) item.append(el("span", "badge", "You"));
        if (p.is_host) item.append(el("span", "badge badge-host", "Host"));
        if (p.status === "waiting")
          item.append(el("span", "badge badge-waiting", "Waiting"));
        item.append(el("span", "score", `${p.score ?? 0} pts`));

        if (
          state.me.is_host &&
          p.id !== state.me.id &&
          p.status === "active" &&
          p.online
        ) {
          const promote = button("btn btn-small", "Make host", async () => {
            if (
              !confirm(`Make ${p.nickname} the host? You will become a player.`)
            )
              return;
            promote.disabled = true;
            try {
              await actions.call("transfer_host", {
                p_room_id: state.room.id,
                p_player_id: p.id,
              });
            } catch {
              promote.disabled = false;
            }
          });
          item.append(promote);
        }

        if (state.me.is_host && p.id !== state.me.id) {
          const kick = button("btn btn-danger btn-small", "Kick", async () => {
            if (!confirm(`Remove ${p.nickname} from the room?`)) return;
            kick.disabled = true;
            try {
              await actions.call("kick_player", {
                p_room_id: state.room.id,
                p_player_id: p.id,
              });
            } catch {
              kick.disabled = false;
            }
          });
          item.append(kick);
        }
        return item;
      }),
    );
  }

  return { card, update };
}

/* ---------- Player view ---------- */

function buildPlayer() {
  const root = el("div", "stack");
  const waiting = el("div", "card center pop");
  waiting.append(
    el("h2", "", "Waiting for host…"),
    el("p", "muted", "The round will start soon."),
  );
  const players = playerList();
  root.append(waiting, players.card);
  return { root, isHost: false, update: players.update };
}

/* ---------- Host view ---------- */

function buildHost(firstState, firstActions) {
  let state = firstState;
  let actions = firstActions;
  let hostPlays = false;
  let questions = [];
  const picked = new Set();
  let pickSignature = "";

  const root = el("div", "stack");

  // Room code and invite link
  const codeCard = el("div", "card stack center pop");
  const code = el("div", "room-code", state.room.code);
  const copy = button("btn btn-block", "🔗 Copy invite link", async () => {
    const link = new URL(
      `index.html?invite=${encodeURIComponent(state.room.invite_token)}`,
      location.href,
    ).href;
    try {
      await navigator.clipboard.writeText(link);
      actions.toast("Invite link copied!");
    } catch {
      prompt("Copy this invite link:", link);
    }
  });
  codeCard.append(el("p", "muted", "Room code"), code, copy);

  const players = playerList();

  // Round setup
  const setup = el("form", "card stack");
  setup.noValidate = true;

  const playSwitch = button("btn btn-block", "", () => {
    hostPlays = !hostPlays;
    syncForm();
  });
  playSwitch.setAttribute("role", "switch");

  const playNote = el(
    "p",
    "muted",
    "A random bank question and random imposters will be used, so you can't peek.",
  );

  // Question
  const questionBox = el("div", "stack");
  const fromBank = radio("source", "bank", "From the question bank", true);
  const typed = radio("source", "typed", "Type my own", false);

  const bankBox = el("div", "stack");
  const select = el("select", "input");
  const preview = el("p", "muted");
  const retry = button(
    "btn btn-small hidden",
    "Reload questions",
    loadQuestions,
  );
  bankBox.append(field("Question", select), preview, retry);

  const typedBox = el("div", "stack hidden");
  const normal = el("textarea", "input");
  normal.maxLength = 300;
  const imposter = el("textarea", "input");
  imposter.maxLength = 300;
  typedBox.append(
    field("Normal question", normal),
    field("Imposter question (related)", imposter),
  );
  questionBox.append(
    el("h3", "", "Question"),
    fromBank.label,
    typed.label,
    bankBox,
    typedBox,
  );

  // Imposters
  const imposterBox = el("div", "stack");
  const randomMode = radio("mode", "random", "Pick randomly", true);
  const manualMode = radio("mode", "manual", "I'll pick them", false);
  const modeBox = el("div", "stack");
  modeBox.append(randomMode.label, manualMode.label);

  const count = el("input", "input");
  count.type = "number";
  count.inputMode = "numeric";
  count.min = "1";
  count.max = "19";
  count.value = "1";
  const countField = field("Number of imposters", count);
  const pickList = el("ul", "list hidden");
  imposterBox.append(el("h3", "", "Imposters"), modeBox, countField, pickList);

  const startButton = el("button", "btn btn-primary btn-block", "Start round");
  startButton.type = "submit";

  setup.append(
    el("h2", "", "New round"),
    playSwitch,
    playNote,
    questionBox,
    imposterBox,
    startButton,
  );

  const close = button("btn btn-danger btn-block", "Close room", async () => {
    if (!confirm("Close the room for everyone?")) return;
    close.disabled = true;
    try {
      await actions.call("close_room", { p_room_id: state.room.id });
    } catch {
      close.disabled = false;
    }
  });

  root.append(codeCard, players.card, setup, close);

  function syncForm() {
    playSwitch.textContent = `I am also playing: ${hostPlays ? "ON ✅" : "OFF"}`;
    playSwitch.setAttribute("aria-checked", String(hostPlays));
    playSwitch.classList.toggle("btn-primary", hostPlays);
    playNote.classList.toggle("hidden", !hostPlays);
    questionBox.classList.toggle("hidden", hostPlays);
    modeBox.classList.toggle("hidden", hostPlays);

    const useTyped = typed.input.checked;
    bankBox.classList.toggle("hidden", useTyped);
    typedBox.classList.toggle("hidden", !useTyped);

    const manual = !hostPlays && manualMode.input.checked;
    countField.classList.toggle("hidden", manual);
    pickList.classList.toggle("hidden", !manual);
    updatePickList();
  }

  // People who can be chosen as imposter (only when the host is not playing)
  function updatePickList() {
    const candidates = state.players.filter((p) => p.id !== state.me.id);
    const next = JSON.stringify(
      candidates.map((p) => [p.id, p.nickname, p.online]),
    );
    if (next === pickSignature) return;
    pickSignature = next;

    for (const id of picked) {
      if (!candidates.some((p) => p.id === id)) picked.delete(id);
    }

    pickList.replaceChildren(
      ...candidates.map((p) => {
        const item = el("li");
        const label = el("label", "check");
        const box = el("input");
        box.type = "checkbox";
        box.checked = picked.has(p.id);
        box.addEventListener("change", () => {
          if (box.checked) picked.add(p.id);
          else picked.delete(p.id);
        });
        label.append(
          box,
          el("span", p.online ? "online" : "offline", p.nickname),
        );
        item.append(label);
        return item;
      }),
    );
  }

  function updatePreview() {
    const q = questions.find((item) => String(item.id) === select.value);
    preview.textContent = q
      ? `Normal: ${q.normal}${q.imposter ? ` | Imposter: ${q.imposter}` : ""}`
      : "";
  }

  async function loadQuestions() {
    retry.classList.add("hidden");
    select.replaceChildren(new Option("🎲 Random question", "random"));
    try {
      const data = await actions.call("list_questions", {});
      const rows = Array.isArray(data) ? data : (data?.questions ?? []);
      questions = rows.map((q) => {
        const id = q.id ?? q.question_id;
        return {
          id,
          normal:
            q.normal_question ?? q.normal_text ?? q.normal ?? `Question ${id}`,
          imposter: q.imposter_question ?? q.imposter_text ?? q.imposter ?? "",
        };
      });
      questions.forEach((q) => select.add(new Option(q.normal, String(q.id))));
    } catch {
      retry.classList.remove("hidden");
    }
    updatePreview();
  }

  select.addEventListener("change", updatePreview);
  [fromBank, typed, randomMode, manualMode].forEach((r) =>
    r.input.addEventListener("change", syncForm),
  );

  setup.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (startButton.disabled) return;

    const params = {
      p_room_id: state.room.id,
      p_host_plays: hostPlays,
      p_question_id: null,
      p_normal: null,
      p_imposter: null,
      p_imposter_ids: null,
      p_imposter_count: null,
    };

    // Question (when the host plays, the database picks it)
    if (!hostPlays) {
      if (typed.input.checked) {
        params.p_normal = normal.value.trim();
        params.p_imposter = imposter.value.trim();
        if (!params.p_normal || !params.p_imposter) {
          return actions.toast("Type both questions.");
        }
      } else {
        if (!questions.length)
          return actions.toast("The question bank is empty or not loaded.");
        const id =
          select.value === "random"
            ? questions[Math.floor(Math.random() * questions.length)].id
            : select.value;
        params.p_question_id = Number(id);
      }
    }

    // Imposters
    const playing = state.players.filter(
      (p) => hostPlays || p.id !== state.me.id,
    ).length;
    const manual = !hostPlays && manualMode.input.checked;
    const total = manual ? picked.size : Number(count.value);

    if (!Number.isInteger(total) || total < 1) {
      return actions.toast("Choose at least one imposter.");
    }
    if (total >= playing) {
      return actions.toast("You need more players than imposters.");
    }
    if (manual) params.p_imposter_ids = [...picked];
    else params.p_imposter_count = total;

    startButton.disabled = true;
    try {
      await actions.call("start_round", params);
    } catch {
      // error toast already shown
    } finally {
      startButton.disabled = false;
    }
  });

  function update(newState, newActions) {
    state = newState;
    actions = newActions;
    code.textContent = state.room.code;
    players.update(state, actions);
    updatePickList();
  }

  syncForm();
  loadQuestions();

  return { root, isHost: true, update };
}

/* ---------- Entry point ---------- */

export function render(container, state, actions) {
  const isHost = state.me.is_host;
  if (!view || view.root.parentNode !== container || view.isHost !== isHost) {
    view = isHost ? buildHost(state, actions) : buildPlayer();
    container.replaceChildren(view.root);
  }
  view.update(state, actions);
}
