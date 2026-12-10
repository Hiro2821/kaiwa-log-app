const encode = (bytes) =>
  Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
function decode(s) {
  if (typeof s !== "string" || s.length % 2 || !/^[0-9a-f]+$/.test(s))
    throw Error("暗号化ファイルの形式が不正です");
  return Uint8Array.from(s.match(/../g), (v) => parseInt(v, 16));
}
async function derive(pass, salt) {
  const raw = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pass),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 },
    raw,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function encrypt(data, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await derive(pass, salt),
    new TextEncoder().encode(JSON.stringify(data)),
  );
  return {
    format: "conversation-encrypted-1",
    salt: encode(salt),
    iv: encode(iv),
    ciphertext: encode(bytes),
  };
}
export async function decrypt(envelope, pass) {
  if (envelope.format !== "conversation-encrypted-1")
    throw Error("暗号化形式が不正です");
  const salt = decode(envelope.salt),
    iv = decode(envelope.iv);
  if (salt.length !== 16 || iv.length !== 12)
    throw Error("暗号化パラメータが不正です");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    await derive(pass, salt),
    decode(envelope.ciphertext),
  );
  return JSON.parse(new TextDecoder().decode(plain));
}
