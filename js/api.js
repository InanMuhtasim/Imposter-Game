import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

function makeClient() {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  try {
    return createClient(SUPABASE_URL.trim(), SUPABASE_KEY.trim());
  } catch (error) {
    console.error(error);
    return null;
  }
}

export const supabase = makeClient();

let initPromise = null;

async function signIn() {
  if (!supabase) throw new Error("NOT_CONFIGURED");

  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (data.session) return data.session.user; // same player after a refresh

  const result = await supabase.auth.signInAnonymously();
  if (result.error) throw result.error;
  return result.data.user;
}

export function init() {
  if (!initPromise) {
    initPromise = signIn().catch((error) => {
      initPromise = null; // allow another try
      throw error;
    });
  }
  return initPromise;
}

export async function call(fnName, params = {}) {
  await init();
  const { data, error } = await supabase.rpc(fnName, params);
  if (error) throw error;
  return data;
}

export function getState(roomId) {
  return call("get_state", { p_room_id: roomId });
}

// Runs callback() whenever the room changes. Returns a function that stops listening.
export function subscribe(roomId, callback) {
  let channel = null;
  let stopped = false;

  init()
    .then(async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session)
        await supabase.realtime.setAuth(data.session.access_token);
      if (stopped) return;

      channel = supabase
        .channel(`room-${roomId}-${Math.random().toString(36).slice(2)}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "room_signals",
            filter: `room_id=eq.${roomId}`,
          },
          () => callback(),
        )
        .subscribe((status) => {
          // Also refresh on (re)connect, so missed changes are picked up
          if (status === "SUBSCRIBED") callback();
        });
    })
    .catch((error) => console.error(error));

  return () => {
    stopped = true;
    if (channel) supabase.removeChannel(channel);
  };
}
