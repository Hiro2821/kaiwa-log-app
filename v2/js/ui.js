export const e = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const link = (path, label, cls = "button") =>
  `<a class="${cls}" href="#/${e(path)}">${e(label)}</a>`;
export const options = (items, current) =>
  items
    .map(
      ([v, l]) =>
        `<option value="${e(v)}" ${v === current ? "selected" : ""}>${e(l)}</option>`,
    )
    .join("");
export const field = (
  key,
  label,
  value = "",
  type = "text",
  required = false,
) =>
  `<label>${e(label)}${type === "area" ? `<textarea name="${key}" ${required ? "required" : ""}>${e(value)}</textarea>` : `<input name="${key}" type="${type}" value="${e(value)}" ${required ? "required" : ""}>`}</label>`;
export const select = (key, label, items, v) =>
  `<label>${e(label)}<select name="${key}">${options(items, v)}</select></label>`;
export const check = (key, label, on = false) =>
  `<label class="check"><input type="checkbox" name="${key}" ${on ? "checked" : ""}>${e(label)}</label>`;
export const panel = (label, html) =>
  `<section><h2>${e(label)}</h2>${html}</section>`;
export const empty = (label) => `<p class="muted">${e(label)}</p>`;
export const importance = [
  ["0", "通常"],
  ["1", "重要"],
  ["2", "特に重要"],
];
