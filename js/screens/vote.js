let view = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function build(firstState, firstActions) {
  let state = firstState;
  let actions = firstActions;
  let selectedId = null; // the player I have tapped but not yet confirmed
  let justVoted = false; // my vote was sent, the live update may not be here yet
  let lastHasVoted = false;
  let sending = false;
  const buttons = new Map(); // player_id -> button

  const root = el("div", "stack");

  // Top card
  const intro = el("div", "card center pop");
  const title = el("h2");
  const hint = el("p", "muted");
  const ask = el("p", "muted hidden");
  intro.append(title, hint, ask);

  // How many have voted (never who voted for whom)
  const progressBox = el("div", "card stack");
  const count = el("p", "center");
  const bar = document.createElement("progress");
  bar.style.width = "100%";
  bar.style.accentColor = "var(--pink)";
  const pending = el("p", "muted center hidden");
  progressBox.append(count, bar, pending);

  // Voting buttons
  const voteList = el("div", "vote-list");
  const noOne = el("p", "muted center hidden", "There is nobody to vote for.");
  const confirm = el(
    "button",
    "btn btn-primary btn-block",
    "Pick a player first",
  );
  confirm.type = "button";
  confirm.disabled = true;

  // Suspense / tie screen (after voting is closed)
  const wait = el("div", "card center pop hidden");
  const waitIcon = el("div", "hero-icon");
  const waitTitle = el("h2");
  const waitHint = el("p", "muted");
  wait.append(waitIcon, waitTitle, waitHint);

  // Host buttons
  const hostBox = el("div", "stack hidden");
  const closeBtn = el("button", "btn btn-block hidden", "Close voting 🔒");
  closeBtn.type = "button";
  const revoteBtn = el(
    "button",
    "btn btn-primary btn-block hidden",
    "Re-vote 🔁",
  );
  revoteBtn.type = "button";
  const revealBtn = el(
    "button",
    "btn btn-primary btn-block hidden",
    "Reveal the imposter 🕵️",
  );
  revealBtn.type = "button";
  hostBox.append(closeBtn, revoteBtn, revealBtn);

  root.append(intro, progressBox, voteList, noOne, confirm, wait, hostBox);

  function isLocked() {
    return Boolean(state.me.has_voted) || justVoted;
  }

  async function hostAction(button, fnName) {
    button.disabled = true;
    try {
      await actions.call(fnName, { p_room_id: state.room.id });
    } catch {
      // error toast already shown
    } finally {
      button.disabled = false;
    }
  }

  closeBtn.addEventListener("click", () =>
    hostAction(closeBtn, "close_voting"),
  );
  revoteBtn.addEventListener("click", () => hostAction(revoteBtn, "revote"));
  revealBtn.addEventListener("click", () =>
    hostAction(revealBtn, "show_results"),
  );

  function choose(playerId) {
    if (isLocked() || sending) return;
    selectedId = playerId;
    paint();
  }

  confirm.addEventListener("click", async () => {
    if (!selectedId || sending || isLocked()) return;
    sending = true;
    confirm.disabled = true;
    try {
      await actions.call("cast_vote", {
        p_room_id: state.room.id,
        p_target_id: selectedId,
      });
      justVoted = true;
    } catch {
      // error toast already shown
    } finally {
      sending = false;
      paint();
    }
  });

  function syncButtons(candidates, locked) {
    const ids = new Set(candidates.map((p) => p.id));
    for (const [id, button] of buttons) {
      if (!ids.has(id)) {
        button.remove();
        buttons.delete(id);
      }
    }

    candidates.forEach((player, index) => {
      let button = buttons.get(player.id);
      if (!button) {
        button = el("button", "vote-btn");
        button.type = "button";
        button.addEventListener("click", () => choose(player.id));
        buttons.set(player.id, button);
      }
      if (button.textContent !== player.nickname)
        button.textContent = player.nickname;
      const selected = player.id === selectedId;
      button.disabled = locked;
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-pressed", String(selected));
      if (voteList.children[index] !== button) {
        voteList.insertBefore(button, voteList.children[index] ?? null);
      }
    });
  }

  function paint() {
    const { room, me, players } = state;
    const round = state.round;
    const phase = room.phase;
    const outcome = round?.vote_outcome ?? null;
    const isHost = me.is_host;
    const hostPlays = Boolean(room.host_plays);

    // Who takes part in the vote: active players (the host only if playing)
    const isVoter = (p) => p.status === "active" && (!p.is_host || hostPlays);
    const canVote = isVoter(me);
    const voters = players.filter(isVoter);
    const votedCount = voters.filter((p) => p.has_voted).length;
    const candidates = voters.filter((p) => p.id !== me.id);
    const voting = phase === "voting";
    const voteDone = phase === "vote_done";

    // Reset my local choice after a re-vote or when the server cleared my vote
    if (voteDone) {
      justVoted = false;
      selectedId = null;
    }
    if (lastHasVoted && !me.has_voted) {
      justVoted = false;
      selectedId = null;
    }
    lastHasVoted = Boolean(me.has_voted);
    if (selectedId && !candidates.some((p) => p.id === selectedId))
      selectedId = null;
    const locked = isLocked();

    // Intro card
    intro.classList.toggle("hidden", !voting);
    if (!canVote) {
      title.textContent = "👀 You're watching";
      hint.textContent =
        me.status === "waiting"
          ? "You joined during this round, so you can't vote. You play next round!"
          : "You're not playing this round, so you don't vote.";
    } else if (locked) {
      title.textContent = "✅ Vote locked in";
      hint.textContent = "Waiting for the others. Votes stay secret.";
    } else {
      title.textContent = "🕵️ Who is the imposter?";
      hint.textContent = "Tap a player, then confirm. Your vote is secret.";
    }
    const question = round?.my_question;
    ask.textContent = question ? `Your question was: ${question}` : "";
    ask.classList.toggle("hidden", !question || !canVote);

    // Progress
    progressBox.classList.toggle("hidden", !voting);
    count.textContent = `🗳️ ${votedCount} of ${voters.length} have voted`;
    bar.max = Math.max(voters.length, 1);
    bar.value = votedCount;
    const stillVoting = voters
      .filter((p) => !p.has_voted)
      .map((p) => p.nickname);
    pending.textContent = `Still voting: ${stillVoting.join(", ")}`;
    pending.classList.toggle(
      "hidden",
      !(isHost && voting && stillVoting.length),
    );

    // Voting buttons
    const showList = voting && canVote;
    voteList.classList.toggle("hidden", !showList);
    syncButtons(candidates, locked);
    noOne.classList.toggle("hidden", !(showList && !candidates.length));
    confirm.classList.toggle(
      "hidden",
      !(showList && !locked && candidates.length > 0),
    );
    const target = candidates.find((p) => p.id === selectedId);
    confirm.disabled = !target || sending;
    confirm.textContent = target
      ? `Vote for ${target.nickname}`
      : "Pick a player first";

    // Suspense / tie screen
    wait.classList.toggle("hidden", !voteDone);
    if (outcome === "tie") {
      waitIcon.textContent = "🤝";
      waitTitle.textContent = "It's a tie!";
      waitHint.textContent = isHost
        ? "Start a re-vote so everyone can vote again."
        : "The host will start a re-vote. Think carefully!";
    } else {
      waitIcon.textContent = "🥁";
      waitTitle.textContent = "The votes are in…";
      waitHint.textContent = isHost
        ? "Everyone is waiting. Reveal when you're ready."
        : "Waiting for the host to reveal the truth…";
    }

    // Host buttons
    const imposterCount = round?.imposter_ids?.length ?? 1;
    const remaining = voters.length - votedCount;
    hostBox.classList.toggle("hidden", !isHost);
    closeBtn.classList.toggle("hidden", !(isHost && voting));
    closeBtn.classList.toggle("btn-primary", remaining <= 0);
    closeBtn.textContent =
      remaining > 0
        ? `Close voting (${remaining} still voting) 🔒`
        : "Close voting 🔒";
    revoteBtn.classList.toggle(
      "hidden",
      !(isHost && voteDone && outcome === "tie"),
    );
    revealBtn.classList.toggle(
      "hidden",
      !(isHost && voteDone && outcome !== "tie"),
    );
    revealBtn.textContent =
      imposterCount > 1 ? "Reveal the imposters 🕵️" : "Reveal the imposter 🕵️";
  }

  function update(newState, newActions) {
    state = newState;
    actions = newActions;
    paint();
  }

  return {
    root,
    roomId: firstState.room.id,
    round: firstState.round?.number ?? null,
    update,
  };
}

export function render(container, state, actions) {
  const roundNumber = state.round?.number ?? null;
  if (
    !view ||
    view.root.parentNode !== container ||
    view.roomId !== state.room.id ||
    view.round !== roundNumber
  ) {
    view = build(state, actions);
    container.replaceChildren(view.root);
  }
  view.update(state, actions);
}
