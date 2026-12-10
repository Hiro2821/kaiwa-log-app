import { commit, snapshot } from "./db.js";
import { field, check } from "./ui.js";
let generation = 0;
let unlocked = false,
  timer,
  config;
const channel =
  typeof BroadcastChannel === "function"
    ? new BroadcastChannel("conversation-lock-v2")
    : null;
if (channel) channel.onmessage = () => lockNow(false);
export function lockNow(broadcast = true) {
  generation++;
  unlocked = false;
  clearTimeout(timer);
  if (broadcast) channel?.postMessage("lock");
  window.dispatchEvent(new Event("archive-lock"));
}
function reset() {
  clearTimeout(timer);
  if (config && unlocked) timer = setTimeout(lockNow, config.minutes * 60000);
}
for (const ev of ["pointerdown", "keydown", "input"])
  document.addEventListener(ev, reset, { passive: true });
document.addEventListener("visibilitychange", () => {
  if (document.hidden && config?.background) lockNow();
});
async function digest(pass, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pass),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: new Uint8Array(salt),
      iterations: 600000,
      hash: "SHA-256",
    },
    key,
    256,
  );
  return Array.from(new Uint8Array(bits)).join(".");
}
export function lockGate(data, app, render) {
  config = data.settings.find((s) => s.id === "lock");
  if (!config || unlocked) return false;
  app.innerHTML =
    "<h1>アプリロック</h1><form><section>" +
    field("pass", "パスフレーズ", "", "password", true) +
    '<button>解除</button><p role="alert"></p></section></form>';
  const form = app.querySelector("form"),
    out = form.querySelector("p");
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const b = form.querySelector("button");
    const attempt = generation;
    b.disabled = true;
    try {
      const c = (await snapshot()).settings.find((s) => s.id === "lock");
      if (Date.now() < c.until)
        throw Error("試行制限中です。しばらく待ってください。");
      const valid = (await digest(form.elements.pass.value, c.salt)) === c.hash,
        fail = valid ? 0 : (c.fail || 0) + 1;
      await commit([
        {
          table: "settings",
          row: { ...c, fail, until: fail >= 5 ? Date.now() + 60000 : 0 },
        },
      ]);
      if (!valid) throw Error("パスフレーズが一致しません");
      if (
        attempt !== generation ||
        !form.isConnected ||
        (c.background && document.hidden)
      )
        return;
      unlocked = true;
      reset();
      await render();
    } catch (err) {
      out.textContent = err.message;
    } finally {
      b.disabled = false;
    }
  };
  return true;
}
export function lockControls(data, el, render, message) {
  const c = data.settings.find((s) => s.id === "lock");
  el.innerHTML =
    "<h2>アプリロック</h2><p>画面をロックします。端末内の記録とJSONは平文です。パスフレーズを忘れた場合は、バックアップを別の環境で復元できます。</p>" +
    (c
      ? '<button id="lock">今すぐロック</button> <button id="disable">ロックを解除して無効化</button>'
      : "<form>" +
        field("pass", "新しいパスフレーズ（8文字以上）", "", "password", true) +
        field("minutes", "自動ロックまでの分数", 5, "number", true) +
        check("background", "バックグラウンド移行時にロック", true) +
        "<button>設定</button></form>");
  if (c) {
    el.querySelector("#lock").onclick = () => lockNow();
    el.querySelector("#disable").onclick = async () => {
      if (!confirm("ロック設定を解除しますか？")) return;
      await commit([{ table: "settings", row: c, remove: true }]);
      lockNow();
    };
    return;
  }
  el.querySelector("form").onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target.elements,
      pass = f.pass.value,
      minutes = Number(f.minutes.value);
    if (
      pass.length < 8 ||
      !Number.isFinite(minutes) ||
      minutes < 1 ||
      minutes > 1440
    ) {
      message("8文字以上、1〜1440分で指定してください");
      return;
    }
    const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)));
    await commit([
      {
        table: "settings",
        row: {
          id: "lock",
          salt,
          hash: await digest(pass, salt),
          minutes,
          background: f.background.checked,
        },
      },
    ]);
    lockNow();
  };
}
