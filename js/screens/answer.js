let view = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const MODES = [
  ["aloud", "Aloud (only I see them, I read them out)"],
  ["one_by_one", "One by one (appear as I tap)"],
  ["all", "All at once"],
];

function build(firstState, firstActions) {
  let state = firstState;
  let actions = firstActions;
  let sent = false;
  let sentText = "";
  let listSignature = "";
  const skipped = new Set();

  const root = el("div", "stack");

  // Sitting out (joined late or skipped)
  const waiting = el("div", "card center hidden");
  waiting.append(
    el("h2", "", "Sit tight"),
    el("p", "muted", "You'll play in the next round."),
  );

  // Question and answer box
  const mine = el("div", "stack");
  const question = el("div", "question-card pop");

  const form = el("form", "card stack");
  const input = el("textarea", "input");
  input.maxLength = 200;
  input.placeholder = "Type your answer…";
  input.setAttribute("aria-label", "Your answer");
  const submit = el("button", "btn btn-primary btn-block", "Submit answer");
  submit.type = "submit";
  form.append(input, submit);

  const done = el("div", "card center pop hidden");
  const doneText = el("p", "answer-text");
  done.append(
    el("h2", "", "✅ Submitted"),
    doneText,
    el("p", "muted", "Waiting for the others…"),
  );

  mine.append(question, form, done);

  // Host controls
  const hostBox = el("div", "stack hidden");

  const progress = el("div", "card stack");
  const heading = el("h3");
  const list = el("ul", "list");
  progress.append(heading, list);

  const endForm = el("form", "card stack");
  endForm.append(el("h3", "", "How should answers be shown?"));
  const radios = MODES.map(([value, text]) => {
    const label = el("label", "check");
    const radio = el("input");
    radio.type = "radio";
    radio.name = "reveal-mode";
    radio.value = value;
    radio.checked = value === "all";
    label.append(radio, el("span", "", text));
    endForm.append(label);
    return radio;
  });
  const end = el("button", "btn btn-primary btn-block", "End answering");
  end.type = "submit";
  endForm.append(end);

  hostBox.append(progress, endForm);
  root.append(waiting, mine, hostBox);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (submit.disabled) return;
    if (!text) return actions.toast("Type an answer first.");

    submit.disabled = true;
    try {
      await actions.call("submit_answer", {
        p_room_id: state.room.id,
        p_text: text,
      });
      sent = true;
      sentText = text;
      update(state, actions);
    } catch {
      // error toast already shown; keep the typed text
    } finally {
      submit.disabled = false;
    }
  });

  endForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (end.disabled) return;

    const missing = participants().filter(
      (p) => !p.has_answered && !skipped.has(p.id),
    ).length;
    if (
      missing &&
      !confirm(`${missing} player(s) haven't answered. End anyway?`)
    )
      return;

    end.disabled = true;
    try {
      const mode = radios.find((r) => r.checked).value;
      await actions.call("end_answering", {
        p_room_id: state.room.id,
        p_reveal_mode: mode,
      });
    } catch {
      // error toast already shown
    } finally {
      end.disabled = false;
    }
  });

  // Everyone in this round (a host who isn't playing has no question)
  function participants() {
    return state.players.filter(
      (p) =>
        p.status === "active" &&
        !(p.id === state.me.id && !state.round?.my_question),
    );
  }

  function updateHostList() {
    const people = participants();
    const next = JSON.stringify(
      people.map((p) => [
        p.id,
        p.nickname,
        p.online,
        p.has_answered,
        skipped.has(p.id),
      ]),
    );
    if (next === listSignature) return;
    listSignature = next;

    const answered = people.filter((p) => p.has_answered).length;
    heading.textContent = `Answered ${answered} of ${people.length}`;

    list.replaceChildren(
      ...people.map((p) => {
        const item = el("li");
        item.append(
          el(
            "span",
            `player-name ${p.online ? "online" : "offline"}`,
            p.nickname,
          ),
        );

        if (skipped.has(p.id)) {
          item.append(el("span", "badge badge-waiting", "Skipped"));
        } else if (p.has_answered) {
          item.append(el("span", "badge badge-done", "Answered"));
        } else {
          item.append(el("span", "badge", "Thinking…"));
          if (p.id !== state.me.id) {
            const skip = el("button", "btn btn-small", "Skip");
            skip.type = "button";
            skip.addEventListener("click", async () => {
              skip.disabled = true;
              try {
                await actions.call("skip_player", {
                  p_room_id: state.room.id,
                  p_player_id: p.id,
                });
                skipped.add(p.id);
                updateHostList();
              } catch {
                skip.disabled = false;
              }
            });
            item.append(skip);
          }
        }
        return item;
      }),
    );
  }

  function update(newState, newActions) {
    state = newState;
    actions = newActions;

    const me = state.players.find((p) => p.id === state.me.id);
    const myQuestion = state.round?.my_question;
    const isWaiting = state.me.status === "waiting";
    const answered = sent || Boolean(me?.has_answered);

    waiting.classList.toggle("hidden", !isWaiting);
    mine.classList.toggle("hidden", isWaiting || !myQuestion);
    question.textContent = myQuestion || "";
    form.classList.toggle("hidden", answered);
    done.classList.toggle("hidden", !answered);

    const saved = state.round?.answers?.find(
      (a) => a.player_id === state.me.id,
    );
    doneText.textContent = saved?.text ?? sentText;

    hostBox.classList.toggle("hidden", !state.me.is_host);
    let view = null;

    function el(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }

    const MODES = [
      ["aloud", "Aloud (only I see them, I read them out)"],
      ["one_by_one", "One by one (appear as I tap)"],
      ["all", "All at once"],
    ];

    function build(firstState, firstActions) {
      let state = firstState;
      let actions = firstActions;
      let sent = false;
      let sentText = "";
      let listSignature = "";
      const skipped = new Set();

      const root = el("div", "stack");

      // Sitting out (joined late or skipped)
      const waiting = el("div", "card center hidden");
      waiting.append(
        el("h2", "", "Sit tight"),
        el("p", "muted", "You'll play in the next round."),
      );

      // Question and answer box
      const mine = el("div", "stack");
      const question = el("div", "question-card pop");

      const form = el("form", "card stack");
      const input = el("textarea", "input");
      input.maxLength = 200;
      input.placeholder = "Type your answer…";
      input.setAttribute("aria-label", "Your answer");
      const submit = el("button", "btn btn-primary btn-block", "Submit answer");
      submit.type = "submit";
      form.append(input, submit);

      const done = el("div", "card center pop hidden");
      const doneText = el("p", "answer-text");
      done.append(
        el("h2", "", "✅ Submitted"),
        doneText,
        el("p", "muted", "Waiting for the others…"),
      );

      mine.append(question, form, done);

      // Host controls
      const hostBox = el("div", "stack hidden");

      const progress = el("div", "card stack");
      const heading = el("h3");
      const list = el("ul", "list");
      progress.append(heading, list);

      const answersCard = el("div", "card stack hidden");
      const answerList = el("ul", "list");
      answersCard.append(el("h3", "", "Answers so far"), answerList);
      let answersSignature = "";

      const endForm = el("form", "card stack");
      endForm.append(el("h3", "", "How should answers be shown?"));
      const radios = MODES.map(([value, text]) => {
        const label = el("label", "check");
        const radio = el("input");
        radio.type = "radio";
        radio.name = "reveal-mode";
        radio.value = value;
        radio.checked = value === "all";
        label.append(radio, el("span", "", text));
        endForm.append(label);
        return radio;
      });
      const end = el("button", "btn btn-primary btn-block", "End answering");
      end.type = "submit";
      endForm.append(end);

      hostBox.append(progress, answersCard, endForm);
      root.append(waiting, mine, hostBox);

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const text = input.value.trim();
        if (submit.disabled) return;
        if (!text) return actions.toast("Type an answer first.");

        submit.disabled = true;
        try {
          await actions.call("submit_answer", {
            p_room_id: state.room.id,
            p_text: text,
          });
          sent = true;
          sentText = text;
          update(state, actions);
        } catch {
          // error toast already shown; keep the typed text
        } finally {
          submit.disabled = false;
        }
      });

      endForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (end.disabled) return;

        const missing = participants().filter(
          (p) => !p.has_answered && !skipped.has(p.id),
        ).length;
        if (
          missing &&
          !confirm(`${missing} player(s) haven't answered. End anyway?`)
        )
          return;

        end.disabled = true;
        try {
          const mode = radios.find((r) => r.checked).value;
          await actions.call("end_answering", {
            p_room_id: state.room.id,
            p_reveal_mode: mode,
          });
        } catch {
          // error toast already shown
        } finally {
          end.disabled = false;
        }
      });

      // Everyone in this round (a host who isn't playing has no question)
      function participants() {
        return state.players.filter(
          (p) =>
            p.status === "active" &&
            !(p.id === state.me.id && !state.round?.my_question),
        );
      }

      function updateHostList() {
        const people = participants();
        const next = JSON.stringify(
          people.map((p) => [
            p.id,
            p.nickname,
            p.online,
            p.has_answered,
            skipped.has(p.id),
          ]),
        );
        if (next === listSignature) return;
        listSignature = next;

        const answered = people.filter((p) => p.has_answered).length;
        heading.textContent = `Answered ${answered} of ${people.length}`;

        list.replaceChildren(
          ...people.map((p) => {
            const item = el("li");
            item.append(
              el(
                "span",
                `player-name ${p.online ? "online" : "offline"}`,
                p.nickname,
              ),
            );

            if (skipped.has(p.id)) {
              item.append(el("span", "badge badge-waiting", "Skipped"));
            } else if (p.has_answered) {
              item.append(el("span", "badge badge-done", "Answered"));
            } else {
              item.append(el("span", "badge", "Thinking…"));
              if (p.id !== state.me.id) {
                const skip = el("button", "btn btn-small", "Skip");
                skip.type = "button";
                skip.addEventListener("click", async () => {
                  skip.disabled = true;
                  try {
                    await actions.call("skip_player", {
                      p_room_id: state.room.id,
                      p_player_id: p.id,
                    });
                    skipped.add(p.id);
                    updateHostList();
                  } catch {
                    skip.disabled = false;
                  }
                });
                item.append(skip);
              }
            }
            return item;
          }),
        );
      }

      function updateHostAnswers() {
        // Only a host who isn't playing may see answers
        const answers = state.round?.answers ?? [];
        answersCard.classList.toggle(
          "hidden",
          Boolean(state.round?.my_question) || !answers.length,
        );

        const next = JSON.stringify(answers);
        if (next === answersSignature) return;
        answersSignature = next;

        answerList.replaceChildren(
          ...answers.map((a) => {
            const item = el("li", "stack");
            item.append(
              el("span", "player-name", a.nickname),
              el("span", "answer-text", a.text),
            );
            return item;
          }),
        );
      }

      function update(newState, newActions) {
        state = newState;
        actions = newActions;

        const me = state.players.find((p) => p.id === state.me.id);
        const myQuestion = state.round?.my_question;
        const isWaiting = state.me.status === "waiting";
        const answered = sent || Boolean(me?.has_answered);

        waiting.classList.toggle("hidden", !isWaiting);
        mine.classList.toggle("hidden", isWaiting || !myQuestion);
        question.textContent = myQuestion || "";
        form.classList.toggle("hidden", answered);
        done.classList.toggle("hidden", !answered);

        const saved = state.round?.answers?.find(
          (a) => a.player_id === state.me.id,
        );
        doneText.textContent = saved?.text ?? sentText;

        hostBox.classList.toggle("hidden", !state.me.is_host);
        if (state.me.is_host) {
          updateHostList();
          updateHostAnswers();
        }
      }

      return { root, isHost: firstState.me.is_host, update };
    }

    export function render(container, state, actions) {
      if (
        !view ||
        view.root.parentNode !== container ||
        view.isHost !== state.me.is_host
      ) {
        view = build(state, actions);
        container.replaceChildren(view.root);
      }
      view.update(state, actions);
    }
  }

  return { root, isHost: firstState.me.is_host, update };
}

export function render(container, state, actions) {
  if (
    !view ||
    view.root.parentNode !== container ||
    view.isHost !== state.me.is_host
  ) {
    view = build(state, actions);
    container.replaceChildren(view.root);
  }
  view.update(state, actions);
}
