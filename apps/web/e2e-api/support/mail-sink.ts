import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";

/**
 * A minimal SMTP server for the real-API browser tests: it accepts every
 * message (no TLS, no auth, local only) and appends it as one JSON line to a
 * file, so tests can open the links the API really sent.
 */
export type CapturedMail = { to: string[]; subject: string; text: string };

function decodeQuotedPrintable(value: string): string {
  return value
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-F]{2})/gi, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

function parseMessage(raw: string, recipients: string[]): CapturedMail {
  const separator = raw.search(/\r?\n\r?\n/);
  const headerBlock = separator >= 0 ? raw.slice(0, separator) : raw;
  let body = separator >= 0 ? raw.slice(separator).replace(/^\r?\n\r?\n/, "") : "";
  // Unfold continuation lines before reading headers.
  const headers = headerBlock.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/);
  const header = (name: string) =>
    headers.find((line) => line.toLowerCase().startsWith(`${name.toLowerCase()}:`))?.slice(name.length + 1).trim() ?? "";
  if (/quoted-printable/i.test(header("Content-Transfer-Encoding"))) body = decodeQuotedPrintable(body);
  if (/base64/i.test(header("Content-Transfer-Encoding"))) body = Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
  return { to: recipients, subject: header("Subject"), text: body.replace(/\r\n/g, "\n") };
}

function handle(socket: Socket, file: string) {
  let buffer = "";
  let inData = false;
  let data: string[] = [];
  let recipients: string[] = [];
  const reply = (line: string) => socket.write(`${line}\r\n`);
  reply("220 church-erp-test-sink ESMTP");
  socket.setEncoding("utf8");
  socket.on("data", (chunk: string) => {
    buffer += chunk;
    let index: number;
    while ((index = buffer.indexOf("\r\n")) >= 0) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      if (inData) {
        if (line === ".") {
          inData = false;
          appendFileSync(file, `${JSON.stringify(parseMessage(data.join("\r\n"), recipients))}\n`);
          data = [];
          recipients = [];
          reply("250 OK: captured");
        } else {
          data.push(line.startsWith("..") ? line.slice(1) : line);
        }
        continue;
      }
      const command = line.slice(0, 4).toUpperCase();
      if (command === "EHLO" || command === "HELO") reply("250 church-erp-test-sink");
      else if (command === "MAIL") reply("250 OK");
      else if (command === "RCPT") {
        const match = /<([^>]*)>/.exec(line);
        if (match) recipients.push(match[1].toLowerCase());
        reply("250 OK");
      } else if (command === "DATA") {
        inData = true;
        reply("354 End data with <CR><LF>.<CR><LF>");
      } else if (command === "QUIT") {
        reply("221 Bye");
        socket.end();
      } else reply("250 OK");
    }
  });
  socket.on("error", () => undefined);
}

export function startMailSink(port: number, file: string): Promise<Server> {
  const server = createServer((socket) => handle(socket, file));
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

export function readMail(file: string): CapturedMail[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as CapturedMail);
}
