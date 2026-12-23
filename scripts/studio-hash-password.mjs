#!/usr/bin/env node
/**
 * Generate admin login settings for Blog Studio.
 *
 *   npm run studio:hash-password
 *
 * Asks for a username and password (typed input is hidden) and prints the
 * lines to paste into .env.local. The password itself is never written
 * anywhere - only its scrypt hash.
 * Non-interactive use: printf 'admin\nmy password\n' | npm run studio:hash-password
 */
import crypto from "node:crypto";
import readline from "node:readline";
import { hashPassword } from "../src/lib/blog-studio/auth.js";

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
    if (hidden && process.stdin.isTTY) {
      rl._writeToOutput = (s) => {
        if (s.includes(question)) rl.output.write(s);
        else if (s === "\r\n" || s === "\n") rl.output.write(s);
        else rl.output.write("*".repeat(s.length));
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden && process.stdin.isTTY) process.stdout.write("\n");
      resolve(answer);
    });
  });
}

// When input is piped, read all lines up front.
async function readPiped() {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return data.split(/\r?\n/);
}

let username;
let password;
let confirm;
if (process.stdin.isTTY) {
  username = (await ask("Admin username [admin]: ")).trim() || "admin";
  password = await ask("Password (min 10 characters): ", { hidden: true });
  confirm = await ask("Repeat password: ", { hidden: true });
} else {
  const lines = await readPiped();
  username = (lines[0] || "").trim() || "admin";
  password = lines[1] || "";
  confirm = lines[2] ?? password;
}

if (!/^[A-Za-z0-9._@-]{1,100}$/.test(username)) {
  console.error("Username may only contain letters, numbers and . _ @ -");
  process.exit(1);
}
if (password !== confirm) {
  console.error("Passwords do not match.");
  process.exit(1);
}
if (password.length < 10) {
  console.error("Password must be at least 10 characters.");
  process.exit(1);
}

const hash = hashPassword(password);
const secret = crypto.randomBytes(48).toString("base64url");

console.log(`
Add these lines to .env.local (never commit them), then restart "npm run dev":

ADMIN_USERNAME=${username}
ADMIN_PASSWORD_HASH=${hash}
ADMIN_SESSION_SECRET=${secret}

Then open http://localhost:3000/admin/login
`);
