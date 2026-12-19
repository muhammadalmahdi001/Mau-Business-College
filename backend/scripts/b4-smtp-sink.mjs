// B4: minimal SMTP sink (no auth, no TLS) that records each accepted message, so provider delivery can be checked without an external mail server.
// node scripts/b4-smtp-sink.mjs 2525 /tmp/smtp-sink.jsonl
import net from "node:net";
import fs from "node:fs";
const port = Number(process.argv[2] ?? 2525),
  out = process.argv[3] ?? "/tmp/smtp-sink.jsonl";
net
  .createServer((s) => {
    let buf = "",
      data = false,
      mail = { from: "", to: [], body: "" };
    s.write("220 sink ready\r\n");
    s.on("data", (c) => {
      buf += c.toString();
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (data) {
          if (line === ".") {
            data = false;
            fs.appendFileSync(out, JSON.stringify(mail) + "\n");
            mail = { from: "", to: [], body: "" };
            s.write("250 queued\r\n");
          } else mail.body += line + "\n";
          continue;
        }
        const u = line.toUpperCase();
        if (u.startsWith("EHLO")) s.write("250-sink\r\n250 8BITMIME\r\n");
        else if (u.startsWith("HELO")) s.write("250 sink\r\n");
        else if (u.startsWith("MAIL FROM")) {
          mail.from = line.slice(10);
          s.write("250 ok\r\n");
        } else if (u.startsWith("RCPT TO")) {
          mail.to.push(line.slice(8));
          s.write("250 ok\r\n");
        } else if (u === "DATA") {
          data = true;
          s.write("354 go\r\n");
        } else if (u === "QUIT") {
          s.write("221 bye\r\n");
          s.end();
        } else s.write("250 ok\r\n");
      }
    });
  })
  .listen(port, "127.0.0.1", () => console.log("sink on", port));
