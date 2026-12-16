let view = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function flipIn(node, delay) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  node.animate?.(
    [
      {
        opacity: 0,
        transform: "perspective(600px) rotateX(-90deg) translateY(24px)",
      },
      {
        opacity: 1,
        transform: "perspective(600px) rotateX(8deg)",
        offset: 0.7,
      },
      { opacity: 1, transform: "none" },
    ],
    { duration: 600, delay, easing: "ease-out", fill: "backwards" },
  );
}

function section(titleText) {
  const box = el("section", "card stack pop hidden");
  const body = el("div", "stack");
  box.append(el("h3", "", titleText), body);
  return { box, body };
}

// Counts votes and works out the points earned this round
function tally(round, imposterIds) {
  const votes = Array.isArray(round.votes) ? round.votes : null;
  const counts = new Map(); // target_id -> number of votes
  const delta = new Map(); // player_id -> points this round
  let topId = null; // the single most-voted player (null if nobody or a tie)

  if (votes) {
    for (const vote of votes) {
      counts.set(vote.target_id, (counts.get(vote.target_id) ?? 0) + 1);
      if (imposterIds.includes(vote.target_id)) {
        delta.set(vote.voter_id, (delta.get(vote.voter_id) ?? 0) + 1);
      }
    }
    const max = Math.max(0, ...counts.values());
    const leaders = [...counts].filter(([, n]) => n === max).map(([id]) => id);
    if (max > 0 && leaders.length === 1) topId = leaders[0];
    for (const id of imposterIds) {
      if (id !== topId) delta.set(id, (delta.get(id) ?? 0) + 2);
    }
  }
  return { votes, counts, delta, topId };
}

function build(firstState, firstActions) {
  let state = firstState;
  let actions = firstActions;
  let stage = 0; // 0 = drumroll, 1 = imposter names, 2 = everything else
  let started = false;
  let namesKey = "";
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const root = el("div", "stack");

  const banner = el("div", "card center muted hidden");

  const intro = el("div", "card center pop");
  const icon = el("div", "hero-icon", "🥁");
  const title = el("h2");
  const hint = el("p", "muted");
  intro.append(icon, title, hint);

  const names = el("div", "stack");

  const verdict = el("div", "card center pop hidden");
  verdict.style.fontWeight = "700";

  const questionsSec = section("The two questions");
  const votesSec = section("Who voted for whom");
  const scoreSec = section("Scoreboard");

  const footer = el("div", "stack");
  const next = el("button", "btn btn-primary btn-block", "Next round ➡️");
  next.type = "button";
  const waitText = el(
    "p",
    "muted center",
    "Waiting for the host to start the next round…",
  );
  footer.append(next, waitText);

  root.append(
    banner,
    intro,
    names,
    verdict,
    questionsSec.box,
    votesSec.box,
    scoreSec.box,
    footer,
  );

  next.addEventListener("click", async () => {
    next.disabled = true;
    try {
      await actions.call("back_to_lobby", { p_room_id: state.room.id });
    } catch {
      // error toast already shown
    } finally {
      next.disabled = false;
    }
  });

  function setStage(value) {
    if (!root.isConnected) return; // this screen is gone
    stage = value;
    paint();
  }

  function startStages(imposterCount) {
    if (started) return;
    started = true;
    if (reduced) {
      stage = 2;
      return;
    }
    setTimeout(() => setStage(1), 1800);
    setTimeout(() => setStage(2), 1800 + 900 + imposterCount * 350);
  }

  function paint() {
    const { room, me, players } = state;
    const round = state.round;
    const isHost = me.is_host;
    const canPlay = me.status === "active" && (!isHost || room.host_plays);
    const hasData = Boolean(round) && Array.isArray(round.imposter_ids);

    // Spectator note
    banner.classList.toggle("hidden", canPlay);
    banner.textContent =
      me.status === "waiting"
        ? "👀 You joined during this round, so you watched this one. You play next round!"
        : "👀 You hosted this round without playing.";

    next.classList.toggle("hidden", !isHost);
    waitText.classList.toggle("hidden", isHost);

    if (!hasData) {
      icon.textContent = "⏳";
      title.textContent = "Results are on the way";
      hint.textContent = "Hang tight…";
      hint.classList.remove("hidden");
      names.replaceChildren();
      namesKey = "";
      verdict.classList.add("hidden");
      for (const sec of [questionsSec, votesSec, scoreSec])
        sec.box.classList.add("hidden");
      return;
    }

    const imposterIds = round.imposter_ids;
    const byId = new Map(players.map((p) => [p.id, p]));
    const nameOf = (id) => byId.get(id)?.nickname ?? "Someone";
    const many = imposterIds.length > 1;
    startStages(imposterIds.length);

    // Drumroll, then the imposter names
    if (stage === 0) {
      icon.textContent = "🥁";
      title.textContent = "Drumroll…";
      hint.textContent = many
        ? "Who were the imposters?"
        : "Who was the imposter?";
    } else {
      icon.textContent = "🕵️";
      title.textContent = many ? "The imposters were…" : "The imposter was…";
      hint.textContent = "";
    }
    hint.classList.toggle("hidden", !hint.textContent);

    if (stage >= 1) {
      const key = imposterIds.map((id) => `${id}:${nameOf(id)}`).join("|");
      if (key !== namesKey) {
        namesKey = key;
        names.replaceChildren();
        imposterIds.forEach((id, index) => {
          const suffix = id === me.id ? " (you)" : "";
          const card = el("div", "question-card", `🎭 ${nameOf(id)}${suffix}`);
          names.append(card);
          flipIn(card, index * 350);
        });
      }
    }

    // Everything else appears last
    const showRest = stage >= 2;
    for (const sec of [questionsSec, votesSec, scoreSec]) {
      sec.box.classList.toggle("hidden", !showRest);
    }

    const { votes, counts, delta, topId } = tally(round, imposterIds);

    // Verdict
    verdict.classList.toggle("hidden", !(showRest && votes));
    if (votes) {
      const caught = topId !== null && imposterIds.includes(topId);
      verdict.textContent = caught
        ? "🎯 The group voted out an imposter!"
        : many
          ? "😈 The imposters got away!"
          : "😈 The imposter got away!";
    }

    // Both questions side by side
    const grid = el("div", "game-grid");
    const normalCard = el("div", "answer-card");
    normalCard.append(
      el("div", "answer-name", "Everyone else got"),
      el("div", "answer-text", round.normal_question || "—"),
    );
    const imposterCard = el("div", "answer-card");
    imposterCard.style.borderLeftColor = "var(--red)";
    const imposterLabel = el("div", "answer-name", "Imposters got");
    imposterLabel.style.color = "var(--red)";
    imposterCard.append(
      imposterLabel,
      el("div", "answer-text", round.imposter_question || "—"),
    );
    grid.append(normalCard, imposterCard);
    questionsSec.body.replaceChildren(grid);

    // Who voted for whom (grouped by the player who got the votes)
    const voteList = el("ul", "list");
    if (!votes || !votes.length) {
      votesSec.body.replaceChildren(el("p", "muted", "Nobody voted."));
    } else {
      const groups = [...counts].map(([targetId, n]) => ({
        targetId,
        n,
        voters: votes
          .filter((v) => v.target_id === targetId)
          .map((v) => nameOf(v.voter_id))
          .sort((a, b) => a.localeCompare(b)),
      }));
      groups.sort(
        (a, b) =>
          b.n - a.n || nameOf(a.targetId).localeCompare(nameOf(b.targetId)),
      );

      for (const group of groups) {
        const li = el("li");
        li.append(el("span", "player-name", nameOf(group.targetId)));
        if (group.targetId === topId)
          li.append(el("span", "badge badge-waiting", "Most votes"));
        if (imposterIds.includes(group.targetId)) {
          li.append(el("span", "badge badge-imposter", "Imposter"));
        }
        li.append(
          el("span", "muted", group.n === 1 ? "1 vote" : `${group.n} votes`),
        );
        const from = el("div", "muted", `Voted by: ${group.voters.join(", ")}`);
        from.style.flexBasis = "100%";
        li.append(from);
        voteList.append(li);
      }
      votesSec.body.replaceChildren(voteList);
    }

    // Scoreboard, best score first
    const sorted = [...players].sort(
      (a, b) =>
        (b.score ?? 0) - (a.score ?? 0) || a.nickname.localeCompare(b.nickname),
    );
    const board = el("ol", "scoreboard");
    for (const player of sorted) {
      const li = el("li");
      const suffix = player.id === me.id ? " (you)" : "";
      li.append(el("span", "player-name", `${player.nickname}${suffix}`));
      if (imposterIds.includes(player.id)) {
        li.append(el("span", "badge badge-imposter", "Imposter"));
      }
      const gained = delta.get(player.id);
      if (gained) li.append(el("span", "muted", `+${gained}`));
      li.append(el("span", "score", String(player.score ?? 0)));
      board.append(li);
    }
    scoreSec.body.replaceChildren(board);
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
