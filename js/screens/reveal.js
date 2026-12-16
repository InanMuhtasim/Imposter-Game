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
      { opacity: 0, transform: "perspective(600px) rotateX(-90deg) translateY(24px)" },
      { opacity: 1, transform: "perspective(600px) rotateX(8deg)", offset: 0.7 },
      { opacity: 1, transform: "none" },
    ],
    { duration: 600, delay, easing: "ease-out", fill: "backwards" }
  );
}

function build(firstState, firstActions) {
  let state = firstState;
  let actions = firstActions;
  const cards = new Map(); // player_id -> card, so each card animates only once

  const root = el("div", "stack");

  const intro = el("div", "card center pop");
  const title = el("h2");
  const hint = el("p", "muted");
  intro.append(title, hint);

  const answerList = el("div", "stack");

  const hostBox = el("div", "stack hidden");
  const next = el("button", "btn btn-block hidden", "Reveal next ✨");
  next.type = "button";
  const vote = el("button", "btn btn-primary btn-block", "Start voting 🗳️");
  vote.type = "button";
  hostBox.append(next, vote);

  root.append(intro, answerList, hostBox);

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

  next.addEventListener("click", () => hostAction(next, "reveal_next"));
  vote.addEventListener("click", () => hostAction(vote, "start_voting"));

  function updateCards(answers) {
    const ids = new Set(answers.map((a) => a.player_id));
    for (const [id, card] of cards) {
      if (!ids.has(id)) {
        card.remove();
        cards.delete(id);
      }
    }

    let added = 0;
    answers.forEach((answer, index) => {
      let card = cards.get(answer.player_id);
      const isNew = !card;
      if (isNew) {
        card = el("article", "answer-card");
        card.append(
          el("div", "answer-name", answer.nickname),
          el("div", "answer-text", answer.text)
        );
        cards.set(answer.player_id, card);
      }
      if (answerList.children[index] !== card) {
        answerList.insertBefore(card, answerList.children[index] ?? null);
      }
      if (isNew) flipIn(card, added++ * 150);
    });
  }

  function update(newState, newActions) {
    state = newState;
    actions = newActions;

    const mode = state.round?.reveal_mode;
    const isHost = state.me.is_host;
    const listenOnly = mode === "aloud" && !isHost;
    const answers = listenOnly ? [] : state.round?.answers ?? [];

    if (listenOnly) {
      title.textContent = "👂 Listen up";
      hint.textContent = "The host is reading the answers aloud.";
    } else if (mode === "aloud") {
      title.textContent = "📢 Read these aloud";
      hint.textContent = "Only you can see them.";
    } else {
      title.textContent = "The answers";
      if (mode === "one_by_one" && !answers.length) {
        hint.textContent = "Waiting for the first answer…";
      } else if (mode === "one_by_one") {
        hint.textContent = `${answers.length} shown so far. Discuss!`;
      } else {
        hint.textContent = answers.length ? "Discuss face to face!" : "No answers this round.";
      }
    }

    updateCards(answers);

    hostBox.classList.toggle("hidden", !isHost);
    next.classList.toggle("hidden", mode !== "one_by_one");
  }

  return { root, isHost: firstState.me.is_host, update };
}

export function render(container, state, actions) {
  if (!view || view.root.parentNode !== container || view.isHost !== state.me.is_host) {
    view = build(state, actions);
    container.replaceChildren(view.root);
  }
  view.update(state, actions);
}