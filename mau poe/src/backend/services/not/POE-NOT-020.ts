import { defineService } from "../../core/service";
export default defineService<
  { text: string; maxLen?: number },
  { text: string; stripped: string[] }
>(
  {
    code: "POE-NOT-020",
    name: "Avoid exposing sensitive evidence in notification content",
    roles: "any",
  },
  ({ text, maxLen = 400 }) => {
    const stripped: string[] = [];
    let t = text
      .replace(/https?:\/\/\S*(token|sig|key)=\S+/gi, () => {
        stripped.push("signed_url");
        return "[link removed]";
      })
      .replace(/\b\d{7,9}\b/g, () => {
        stripped.push("long_number");
        return "[number removed]";
      })
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, () => {
        stripped.push("email");
        return "[email removed]";
      });
    if (t.length > maxLen) {
      t = t.slice(0, maxLen - 1) + "…";
      stripped.push("truncated");
    }
    return { text: t, stripped };
  },
);
