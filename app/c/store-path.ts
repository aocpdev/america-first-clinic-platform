export function storePath(code: string, lang: string, custom = false) {
  if (!/^(@[a-z0-9-]{1,80}|[a-zA-Z0-9_-]{1,160})$/.test(code)) throw Error("Invalid store");
  return (
    (code.startsWith("@") ? (custom ? "/" : "/store/" + code.slice(1)) : "/c/" + code) +
    "?lang=" +
    (lang === "es" ? "es" : "en")
  );
}
