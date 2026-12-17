import { createInterface } from "node:readline";

/** Asks a question and echoes what is typed. */
export function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

/**
 * Asks for a password, showing one * per character so you can see typing works.
 * Backspace deletes, pasting works, Ctrl+C cancels. The text itself is never shown.
 */
export function askHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  process.stdout.write(question);

  if (!stdin.isTTY) {
    // Not an interactive console (piped input): read one line without echo.
    return new Promise((resolve) => {
      const rl = createInterface({ input: stdin, terminal: false });
      rl.once("line", (line) => {
        rl.close();
        process.stdout.write("\n");
        resolve(line);
      });
    });
  }

  return new Promise((resolve) => {
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          process.stdout.write("\nCancelled.\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
            process.stdout.write("\b \b");
          }
          continue;
        }
        if (ch === "\u001b") break; // arrow/function keys: drop the rest of the escape sequence
        if (ch < " ") continue; // ignore other control keys
        value += ch;
        process.stdout.write("*");
      }
    };
    stdin.on("data", onData);
  });
}
